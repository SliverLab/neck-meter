import resolve from '@rollup/plugin-node-resolve';
import typescript from '@rollup/plugin-typescript';

/** @type {import('rollup').RollupOptions} */
export default {
  input: 'src/main.ts',
  output: {
    file: 'dist/assets/app.js',
    format: 'es',
    sourcemap: true,
  },
  plugins: [
    resolve({ browser: true, extensions: ['.mjs', '.js', '.ts'] }),
    typescript({ tsconfig: './tsconfig.build.json' }),
  ],
};
