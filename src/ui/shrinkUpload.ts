/**
 * Makes a phone photo small enough to upload (request bodies are capped at about 4 MB).
 * Anything already small is sent untouched, and so is a file the browser can't read;
 * the server then says what's wrong with it.
 */
const SMALL_ENOUGH = 3 * 1024 * 1024;
const LONGEST_SIDE = 2000;

export async function shrinkUpload(formData: FormData, field: string): Promise<FormData> {
  const file = formData.get(field);
  if (!(file instanceof File) || file.size <= SMALL_ENOUGH) return formData;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return formData;
    // JPEG has no transparency; without this, clear areas would turn black.
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (blob && blob.size < file.size) formData.set(field, new File([blob], "photo.jpg", { type: "image/jpeg" }));
  } catch {
    // Not an image this browser can open.
  }
  return formData;
}
