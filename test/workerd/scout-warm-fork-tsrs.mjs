import ts from "typescript";
import { createTsrsBinding } from "../helpers/scout-warm-fork-core.mjs";

const LIBS = globalThis.__SCOUT_WARM_FORK_LIBS__ || {};
const binding = createTsrsBinding(ts, { libDir: "/lib", readLib: (name) => LIBS[name] });

export default {
  fetch(request) {
    return binding.fetch(request);
  },
};
