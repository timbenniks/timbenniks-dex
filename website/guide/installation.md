# Installation

```bash
git clone https://github.com/timbenniks/timbenniks-dex.git
cd timbenniks-dex
npm install
npm link
```

`npm install` compiles `dist/`. `npm link` puts `dex` on your PATH.

Without the link:

```bash
node dist/cli.js --help
npm run dex -- --help     # runs src/ directly under Node
```

Check it:

```bash
dex --version
dex doctor
```
