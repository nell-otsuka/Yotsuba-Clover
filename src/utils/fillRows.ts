/** Spreads cards over rows as evenly as possible. Returns how many share the row, for each card. */
export function fillRows(count: number, perRow: number): number[] {
  const rows = Math.ceil(count / perRow);
  const sizes = Array.from({ length: rows }, (_, row) =>
    Math.floor((count + rows - 1 - row) / rows)
  );
  return sizes.flatMap((size) => Array<number>(size).fill(size));
}
