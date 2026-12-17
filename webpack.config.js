const codemirrorExternals = [
	"@codemirror/autocomplete",
	"@codemirror/collab",
	"@codemirror/commands",
	"@codemirror/language",
	"@codemirror/lint",
	"@codemirror/search",
	"@codemirror/state",
	"@codemirror/view",
	"@lezer/common",
	"@lezer/highlight",
	"@lezer/lr",
].reduce((acc, pkg) => {
	acc[pkg] = `commonjs ${pkg}`;
	return acc;
}, {});

const webpack = require("webpack");

module.exports = {
        devtool: false,
    entry: "./src/main.ts",
    module: {
      rules: [
        {
          test: /\.(ts)$/,
          // Types are checked by `npm run typecheck` (tsc), so bundling only transpiles.
          use: { loader: "ts-loader", options: { transpileOnly: true } },
          exclude: /node_modules/,
        },
        {
            test: /\.css$/,
            loader: "css-loader",
        },
        {
            test: /\.woff2$/,
            type: "asset/inline",
        },
      ],
    },
    resolve: {
        extensions: [".js", ".jsx", ".json", ".ts"],
    },
    externals: {
      obsidian: "commonjs obsidian",
      electron: "commonjs electron",
      ...codemirrorExternals,
    },
    plugins: [
      new webpack.DefinePlugin({
        PLUGIN_VERSION: JSON.stringify(require("./manifest.json").version),
      }),
    ],
    performance: { hints: false },
    output: {
      path: __dirname + '/dist',
      filename: "../main.js",
      libraryTarget: "commonjs",
    },
  };