declare module "*.css";
declare module "*.wasm" {
  const src: string;
  export default src;
}
declare module "*.gz" {
  const src: string;
  export default src;
}
