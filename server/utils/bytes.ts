export const GB = 1024 ** 3;

export function toGB(bytes: number, digits = 2): number {
  return Number((bytes / GB).toFixed(digits));
}
