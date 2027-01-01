/** The PDF itself could not be read (damaged file, or a runtime the PDF reader does not support). */
export class PdfReadError extends Error {
  constructor(cause: unknown) {
    super("pdf_read_failed", { cause });
    this.name = "PdfReadError";
  }
}
