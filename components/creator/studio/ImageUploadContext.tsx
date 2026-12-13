"use client";

import { createContext, useContext } from "react";

import { prepareImage } from "@/lib/content/imageUpload";

// Pengunggah gambar sampul dan isi artikel. Akun demo: simulasi di browser. Akun sungguhan:
// Storage content-images, disediakan editor lewat ImageUploadProvider.
export interface ImageUploader {
  upload: (file: File) => Promise<string>;
  isSimulation: boolean;
}

const ImageUploadContext = createContext<ImageUploader>({ upload: prepareImage, isSimulation: true });

export const ImageUploadProvider = ImageUploadContext.Provider;

export function useImageUpload() {
  return useContext(ImageUploadContext);
}
