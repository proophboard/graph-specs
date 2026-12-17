// monaco-editor only ships types for its package root. We import single modules (to avoid bundling all
// languages), whose types are those of the root module.
declare module "monaco-editor/editor/editor.api.js" {
  export * from "monaco-editor";
}
declare module "monaco-editor/editor/editor.worker.js?worker" {
  const WorkerFactory: new () => Worker;
  export default WorkerFactory;
}
declare module "monaco-editor/*";
