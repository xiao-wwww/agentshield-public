import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    license: { fileName: "sdk-licenses.txt" },
    lib: {
      entry: {
        "shield-core": "packages/shield-core/src/index.ts",
        "runtime-adapter": "packages/runtime-adapter/src/index.ts",
      },
      formats: ["es"],
    },
  },
});
