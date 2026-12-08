const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_WIDTH = 1280;
// localStorage terbatas sekitar 5 MB, jadi setiap gambar simulasi dijaga tetap kecil.
const MAX_DATA_URL_LENGTH = 700 * 1024;

// Pesan error gambar, atau null bila valid (PRD FR-15).
export function validateImage(file: { type: string; size: number }) {
  if (!IMAGE_TYPES.includes(file.type)) return "Format tidak didukung. Gunakan JPG, PNG, atau WebP.";
  if (file.size > MAX_IMAGE_BYTES) return "Ukuran file terlalu besar. Ukuran maksimal 2 MB.";
  return null;
}

// Gambar diperkecil ke lebar maksimal 1280px di kanvas.
async function resizeImage(file: File) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Gambar tidak bisa dibaca. Coba file lain.");
  }

  const scale = Math.min(1, MAX_WIDTH / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

// Simulasi upload untuk akun demo: gambar disimpan sebagai data URL di browser.
export async function prepareImage(file: File) {
  const canvas = await resizeImage(file);
  const dataUrl = canvas.toDataURL("image/webp", 0.8);
  if (dataUrl.length > MAX_DATA_URL_LENGTH) throw new Error("Gambar terlalu besar untuk disimpan di browser. Coba gambar yang lebih sederhana.");
  return dataUrl;
}

// Gambar WebP untuk diunggah ke Storage (akun sungguhan). Batas 2 MB tetap dijaga bucket.
export async function prepareImageBlob(file: File) {
  const canvas = await resizeImage(file);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (!blob) throw new Error("Gambar tidak bisa diproses. Coba file lain.");
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("Ukuran file terlalu besar. Ukuran maksimal 2 MB.");
  return blob;
}
