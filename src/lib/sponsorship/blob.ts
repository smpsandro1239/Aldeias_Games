import { put } from "@vercel/blob";

const MAX_LOGO_BYTES = 200 * 1024;

type ImageFormat = "png" | "jpeg" | "webp";
type ImageDimensions = { width: number; height: number };

export interface SponsorLogoUpload {
  url: string;
  blobKey: string;
}

export type SponsorLogoValidationReason = "too_large" | "invalid_format" | "invalid_dimensions";

export class SponsorLogoValidationError extends Error {
  constructor(
    public readonly reason: SponsorLogoValidationReason,
    message: string,
  ) {
    super(message);
    this.name = "SponsorLogoValidationError";
  }
}


function readDimensions(buffer: Buffer, format: ImageFormat): ImageDimensions {
  if (format === "png") {
    if (buffer.length < 24) throw new TypeError("PNG truncado.");
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }

  if (format === "webp") {
    if (buffer.length < 30) throw new TypeError("WebP truncado.");
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      return {
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3),
      };
    }
    if (chunk === "VP8L" && buffer[20] === 0x2f) {
      const b1 = buffer[21], b2 = buffer[22], b3 = buffer[23], b4 = buffer[24];
      return {
        width: 1 + b1 + ((b2 & 0x3f) << 8),
        height: 1 + ((b2 & 0xc0) >> 6) + (b3 << 2) + ((b4 & 0x0f) << 10),
      };
    }
    if (chunk === "VP8 " && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
      return {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }
    throw new TypeError("Cabeçalho WebP não suportado ou inválido.");
  }

  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > buffer.length) break;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) break;
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      if (segmentLength < 7) break;
      return { height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
    }
    offset += segmentLength;
  }
  throw new TypeError("JPEG sem segmento de dimensões válido.");
}

function detectImage(buffer: Buffer): { format: ImageFormat; contentType: string; extension: string } {
  if (buffer.length >= 24 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { format: "png", contentType: "image/png", extension: "png" };
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { format: "jpeg", contentType: "image/jpeg", extension: "jpg" };
  }
  if (buffer.length >= 16 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return { format: "webp", contentType: "image/webp", extension: "webp" };
  }
  throw new TypeError("Formato de logótipo inválido: apenas PNG, JPG e WebP.");
}

function slugify(value: string): string {
  const slug = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug || "patrocinador";
}

export async function uploadSponsorLogo(
  buffer: Buffer,
  filename: string,
  jogoId: string,
): Promise<SponsorLogoUpload> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new SponsorLogoValidationError("invalid_format", "O ficheiro do logótipo está vazio ou é inválido.");
  }
  if (buffer.length >= MAX_LOGO_BYTES) {
    throw new SponsorLogoValidationError("too_large", "O logótipo tem de ter menos de 200 KB.");
  }
  if (!jogoId || /[/\\]/.test(jogoId) || jogoId === "." || jogoId === "..") {
    throw new TypeError("jogoId inválido.");
  }

  let image: ReturnType<typeof detectImage>;
  try {
    image = detectImage(buffer);
  } catch (error) {
    throw new SponsorLogoValidationError(
      "invalid_format",
      error instanceof Error ? error.message : "Formato de logótipo inválido.",
    );
  }

  let dimensions: ImageDimensions;
  try {
    dimensions = readDimensions(buffer, image.format);
  } catch (error) {
    throw new SponsorLogoValidationError(
      "invalid_dimensions",
      error instanceof Error ? error.message : "Dimensões de imagem inválidas.",
    );
  }
  if (!Number.isSafeInteger(dimensions.width) || !Number.isSafeInteger(dimensions.height) ||
      dimensions.width <= 0 || dimensions.height <= 0) {
    throw new SponsorLogoValidationError("invalid_dimensions", "Dimensões de imagem inválidas.");
  }

  const baseName = filename.replace(/\.[^.]+$/, "");
  const blobKey = `sponsors/${jogoId}/${Date.now()}-${slugify(baseName)}.${image.extension}`;
  const result = await put(blobKey, buffer, {
    access: "public",
    contentType: image.contentType,
    addRandomSuffix: false,
  });
  return { url: result.url, blobKey: result.pathname };
}
