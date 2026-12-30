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
const MinimizerPlugin = require("minimizer-webpack-plugin");
const fs = require("fs");

// math.js's NOTICE (Apache License 2.0), kept in main.js with the other license comments.
const mathjsNotice = fs
  .readFileSync(require("path").join(__dirname, "node_modules/mathjs/NOTICE"), "utf8")
  .trim()
  .split(/\r?\n/)
  .join("\n * ");

// The yaml package's license (ISC), which its files don't carry themselves.
const yamlNotice = fs
  .readFileSync(require("path").join(__dirname, "node_modules/yaml/LICENSE"), "utf8")
  .trim()
  .split(/\r?\n/)
  .join("\n * ");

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
      new webpack.BannerPlugin({
        banner: `/*!\n * ${mathjsNotice}\n */\n/*!\n * yaml\n * ${yamlNotice}\n */`,
        raw: true,
      }),
      new webpack.DefinePlugin({
        PLUGIN_VERSION: JSON.stringify(require("./manifest.json").version),
      }),
    ],
    // Webpack's own minimizer, except that license comments (math.js and its dependencies) stay in
    // main.js instead of a main.js.LICENSE.txt: main.js is the only file users install.
    optimization: {
      minimizer: [
        new MinimizerPlugin({
          test: /\.js$/,
          minify: MinimizerPlugin.terserMinify,
          minimizerOptions: { compress: { passes: 2 } },
          extractComments: false,
        }),
      ],
    },
    performance: { hints: false },
    output: {
      path: __dirname + '/dist',
      filename: "../main.js",
      libraryTarget: "commonjs",
    },
  };