module.exports = [
  { ignores:['node_modules/**','**/node_modules/**','**/dist/**','.local-secrets/**','.verification/**'] },
  { files:['**/*.js','**/*.jsx'],languageOptions:{ecmaVersion:'latest',sourceType:'commonjs',parserOptions:{ecmaFeatures:{jsx:true}},
    globals:Object.fromEntries(['require','module','__dirname','process','Buffer','console','setTimeout','clearTimeout','setInterval','clearInterval','queueMicrotask','fetch','URL','URLSearchParams','Blob','AbortController','AbortSignal','navigator','document','location','sessionStorage','crypto'].map(name=>[name,'readonly']))},
    rules:{'no-undef':'error','no-unreachable':'error','no-dupe-keys':'error','no-constant-binary-expression':'error'} },
  { files:['examples/demo-web/**/*.js','examples/demo-web/**/*.jsx'],languageOptions:{sourceType:'module'} }
  ,{files:['examples/demo-mobile/index.js','examples/demo-mobile/src/**/*.jsx'],languageOptions:{sourceType:'module',globals:{__DEV__:'readonly'}}}
];
