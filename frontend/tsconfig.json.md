# `frontend/tsconfig.json`

## Contents
compilerOptions: target ES2022, lib [DOM,DOM.Iterable,ES2022], module esnext,
moduleResolution bundler, strict true, noEmit true, esModuleInterop true, resolveJsonModule true,
isolatedModules true, skipLibCheck true, incremental true, jsx preserve (framework typing only),
plugins [{name:"next"}], baseUrl ".", paths {"@/*":["./src/*"]}.
include ["next-env.d.ts",".next/types/**/*.ts","src/**/*.ts","tests/**/*.ts","*.ts"], exclude node_modules.
Do not weaken strictness for migration-derived nullable fields. Test npm run typecheck and npm run build.

Next adds allowJs:true during build; strict TypeScript source checking remains enabled. No application JavaScript or UI files are introduced.
