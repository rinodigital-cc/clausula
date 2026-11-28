// O pacote não publica tipos para o worker; só precisamos do módulo carregado.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
