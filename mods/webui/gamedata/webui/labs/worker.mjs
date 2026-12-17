// labs: a module worker (type: "module"), with a static import
import { answer } from "./util.mjs";
self.onmessage = () => self.postMessage({ kind: "module", answer: answer(), webui: typeof self.webui });
