/** About 300 dots for an inch, which is as sharp as a good printer. */
const DOTS_PER_MM = 12
/** Larger pictures fail in many programs. */
const MOST = 12_000

/** Turns a picture of lines, whose size is in millimetres, into one of dots. */
export async function pngOf(svg: string): Promise<Uint8Array> {
  const [, w, h] = (/ width="([\d.]+)mm" height="([\d.]+)mm"/.exec(svg) ?? []).map(Number)
  const scale = Math.min(DOTS_PER_MM, MOST / Math.max(w, h))
  const [width, height] = [Math.round(w * scale), Math.round(h * scale)]
  const picture = new Image(width, height)
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/ width="[\d.]+mm" height="[\d.]+mm"/, ` width="${width}" height="${height}"`))}`
  await picture.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.drawImage(picture, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (blob == null) throw new Error('The picture is too large.')
  return new Uint8Array(await blob.arrayBuffer())
}
