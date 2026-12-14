-- 每日 Server酱 推送：发送今天的电脑/写字占比
-- 在 Supabase SQL Editor 整段执行。
-- 假设 push_settings 表已经建好；这里补字段、函数、定时任务。

create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table public.push_settings
  add column if not exists push_time text not null default '22:00',
  add column if not exists last_sent_date text;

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

      perform net.http_post(
        url := 'https://sctapi.ftqq.com/' || r.token || '.send',
        body := payload,
        headers := '{"Content-Type":"application/json"}'::jsonb
      );
    end if;

    update public.push_settings
      set last_sent_date = local_date
      where user_id = r.user_id;
  end loop;
end;
$$;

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
