module.exports = [
  { ignores:['node_modules/**','**/node_modules/**','**/dist/**','.local-secrets/**','.verification/**'] },
  { files:['**/*.js','**/*.jsx'],languageOptions:{ecmaVersion:'latest',sourceType:'commonjs',parserOptions:{ecmaFeatures:{jsx:true}},
    globals:Object.fromEntries(['require','module','__dirname','process','Buffer','console','setTimeout','clearTimeout','setInterval','clearInterval','fetch','URL','AbortSignal','navigator','document'].map(name=>[name,'readonly']))},
    rules:{'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error','no-constant-binary-expression':'error'} },
  { files:['examples/demo-web/**/*.js','examples/demo-web/**/*.jsx'],languageOptions:{sourceType:'module'} }
];
