import { PageResponse } from './types';

function validatePage<T>(data: PageResponse<T>): PageResponse<T> {
  if (!Array.isArray(data.content) || !Number.isInteger(data.totalPages) || data.totalPages < 0) {
    throw new Error('Сервер вернул некорректную страницу данных.');
  }
  return data;
}

export async function collectPages<T>(load: (page: number) => Promise<PageResponse<T>>): Promise<T[]> {
  const firstPage = validatePage(await load(0));
  if (firstPage.totalPages <= 1) {
    return [...firstPage.content];
  }
  const restPages = await Promise.all(
    Array.from({ length: firstPage.totalPages - 1 }, (_, index) => load(index + 1).then(validatePage))
  );
  return [firstPage.content, ...restPages.map((p) => p.content)].flat();
}
