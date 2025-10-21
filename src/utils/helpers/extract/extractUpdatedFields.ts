export const extractUpdatedFields = <T extends object>(
  original: T,
  updated: Partial<T>
): Partial<T> => {
  const result: Partial<T> = {};

  (Object.keys(updated) as (keyof T)[]).forEach((key) => {
    if (updated[key] !== undefined && key in original) {
      result[key] = original[key];
    }
  });

  return result;
};