export function isVideoUrl(url: string): boolean {
  return /\.(mp4|mov)$/i.test(url)
}

export function filesOf({ fileUrls, fileUrl }: { fileUrls?: string[] | null; fileUrl?: string | null }): string[] {
  return fileUrls?.length ? fileUrls : fileUrl ? [fileUrl] : []
}
