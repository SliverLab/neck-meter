-- 每日 Server酱 推送：发送今天的电脑/写字占比
-- 在 Supabase SQL Editor 整段执行。
-- 假设 push_settings 表已经建好；这里补字段、函数、定时任务。

create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.push_settings
  add column if not exists push_time text not null default '22:00',
  add column if not exists last_sent_date text,
  add column if not exists last_request_id bigint,
  add column if not exists last_push_status text,
  add column if not exists last_push_error text,
  add column if not exists last_pushed_at timestamptz;

-- 发送函数：每 5 分钟被 cron 调一次。
-- 到用户设定的时间后，只发今天的数据；同一天只发一次。
create or replace function public.send_daily_push()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  local_time timestamp;
  local_date text;
  local_hm text;
  c_fwd numeric;
  c_meas numeric;
  w_fwd numeric;
  w_meas numeric;
  msg text;
  payload jsonb;
  req_id bigint;
begin
  local_time := now() at time zone 'Asia/Shanghai';
  local_date := to_char(local_time, 'YYYY-MM-DD');
  local_hm := to_char(local_time, 'HH24:MI');

  for r in
    select user_id, token, push_time
    from public.push_settings
    where enabled
      and provider = 'serverchan'
      and push_time <= local_hm
      and (last_sent_date is null or last_sent_date <> local_date)
  loop
    req_id := null;

    select
      coalesce(sum(computer_forward_s), 0),
      coalesce(sum(computer_measured_s), 0),
      coalesce(sum(writing_forward_s), 0),
      coalesce(sum(writing_measured_s), 0)
    into c_fwd, c_meas, w_fwd, w_meas
    from public.sessions
    where user_id = r.user_id
      and date = local_date;

    -- 今天没有任何有效测量就不发，但仍然标记已处理，避免每 5 分钟重试
    if coalesce(c_meas, 0) + coalesce(w_meas, 0) > 0 then
      msg := '今天的结果' || E'\n\n'
        || '电脑：' || round(coalesce(c_meas, 0) / 60.0)::int || ' 分钟，前伸 '
        || (case when coalesce(c_meas, 0) > 0 then round(c_fwd / c_meas * 100, 1) else 0 end) || '%' || E'\n\n'
        || '写字：' || round(coalesce(w_meas, 0) / 60.0)::int || ' 分钟，前伸 '
        || (case when coalesce(w_meas, 0) > 0 then round(w_fwd / w_meas * 100, 1) else 0 end) || '%';

      payload := jsonb_build_object(
        'title', '今天的脖子',
        'desp', msg
      );

      req_id := net.http_post(
        url := 'https://sctapi.ftqq.com/' || r.token || '.send',
        body := payload,
        headers := '{"Content-Type":"application/json"}'::jsonb
      );
    end if;

    update public.push_settings
      set last_sent_date = local_date,
          last_request_id = req_id,
          last_push_status = case when req_id is null then 'skipped' else 'pending' end,
          last_push_error = null,
          last_pushed_at = case when req_id is null then last_pushed_at else now() end
      where user_id = r.user_id;
  end loop;
end;
$$;

-- 账号面板的“发送测试”按钮调用这个 RPC。
-- 只能给当前登录用户自己发，不需要把 SendKey 暴露给前端。
create or replace function public.send_test_push()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  r record;
  req_id bigint;
  local_date text;
  c_fwd numeric;
  c_meas numeric;
  w_fwd numeric;
  w_meas numeric;
  msg text;
  payload jsonb;
begin
  if uid is null then
    raise exception '请先登录';
  end if;

  select token into r
  from public.push_settings
  where user_id = uid
    and enabled
    and provider = 'serverchan';

  if not found or r.token is null then
    raise exception '请先绑定 Server酱 SendKey';
  end if;

  local_date := to_char(now() at time zone 'Asia/Shanghai', 'YYYY-MM-DD');

  select
    coalesce(sum(computer_forward_s), 0),
    coalesce(sum(computer_measured_s), 0),
    coalesce(sum(writing_forward_s), 0),
    coalesce(sum(writing_measured_s), 0)
  into c_fwd, c_meas, w_fwd, w_meas
  from public.sessions
  where user_id = uid
    and date = local_date;

  if coalesce(c_meas, 0) + coalesce(w_meas, 0) > 0 then
    msg := '今天的结果' || E'\n\n'
      || '电脑：' || round(coalesce(c_meas, 0) / 60.0)::int || ' 分钟，前伸 '
      || (case when coalesce(c_meas, 0) > 0 then round(c_fwd / c_meas * 100, 1) else 0 end) || '%' || E'\n\n'
      || '写字：' || round(coalesce(w_meas, 0) / 60.0)::int || ' 分钟，前伸 '
      || (case when coalesce(w_meas, 0) > 0 then round(w_fwd / w_meas * 100, 1) else 0 end) || '%';
  else
    msg := '今天还没有测量记录。';
  end if;

  payload := jsonb_build_object(
    'title', '测试：今天的脖子',
    'desp', msg
  );

  req_id := net.http_post(
    url := 'https://sctapi.ftqq.com/' || r.token || '.send',
    body := payload,
    headers := '{"Content-Type":"application/json"}'::jsonb
  );

  update public.push_settings
    set last_request_id = req_id,
        last_push_status = 'pending',
        last_push_error = null,
        last_pushed_at = now()
    where user_id = uid;
end;
$$;

-- 读取最近一次发送的 pg_net 响应，更新并返回状态。
-- Server酱成功业务码是 0。
create or replace function public.get_push_status()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  r record;
  resp record;
  biz text;
begin
  if uid is null then
    return null;
  end if;

  select last_request_id, last_push_status, last_push_error, last_pushed_at
  into r
  from public.push_settings
  where user_id = uid;

  if not found then
    return null;
  end if;

  if r.last_request_id is null then
    return jsonb_build_object(
      'status', coalesce(r.last_push_status, 'none'),
      'error', r.last_push_error,
      'pushedAt', r.last_pushed_at
    );
  end if;

  select status_code, content
  into resp
  from net._http_response
  where id = r.last_request_id
  order by created desc
  limit 1;

  if not found then
    return jsonb_build_object(
      'status', 'pending',
      'error', r.last_push_error,
      'pushedAt', r.last_pushed_at
    );
  end if;

  begin
    biz := resp.content::jsonb ->> 'code';
  exception when others then
    biz := null;
  end;

  if biz = '0' then
    update public.push_settings
      set last_push_status = 'success',
          last_push_error = null
      where user_id = uid;
    return jsonb_build_object(
      'status', 'success',
      'httpStatus', resp.status_code,
      'pushedAt', r.last_pushed_at
    );
  end if;

  update public.push_settings
    set last_push_status = 'failed',
        last_push_error = coalesce(resp.content, '未知错误')
    where user_id = uid;

  return jsonb_build_object(
    'status', 'failed',
    'httpStatus', resp.status_code,
    'error', resp.content,
    'pushedAt', r.last_pushed_at
  );
end;
$$;

grant execute on function public.send_test_push() to authenticated;
grant execute on function public.get_push_status() to authenticated;

-- 每 5 分钟检查一次；函数自己判断是否到了用户设定的时间。
do $$
begin
  perform cron.unschedule('daily-neck-push');
exception when others then
  null;
end $$;

select cron.schedule(
  'daily-neck-push',
  '*/5 * * * *',
  'select public.send_daily_push();'
);

-- 查看任务：
-- select jobname, schedule, active from cron.job where jobname = 'daily-neck-push';

-- 手动测试（把下面 <你的 user_id> 换成 push_settings 表里那一行的 user_id）：
-- update public.push_settings
--   set push_time = to_char(now() at time zone 'Asia/Shanghai', 'HH24:MI')
--   where user_id = '<你的 user_id>';
-- select public.send_daily_push();
