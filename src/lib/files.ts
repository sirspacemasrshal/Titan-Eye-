// Web build stub: evidence capture is Android-only in Phase 2.
export type Bucket = 'photos' | 'signatures' | 'documents';

const unsupported = () => {
  throw new Error('Capturing evidence is only available in the Android app.');
};

export const compressPhoto = async (_uri: string): Promise<string> => unsupported();
export const saveImage = async (_b: Bucket, _p: string, _uri: string): Promise<string> => unsupported();
export const saveFile = async (_b: Bucket, _p: string, _uri: string, _type: string): Promise<string> => unsupported();
export const downloadToLocal = async (_b: Bucket, _p: string): Promise<string> => unsupported();
export const saveSvg = async (_b: Bucket, _p: string, _svg: string): Promise<string> => unsupported();
export const localUri = (_path: string | null | undefined): string | null => null;
export const readLocalText = (_path: string | null | undefined): string | null => null;
export const processUploads = async (): Promise<void> => {};
export const startUploadLoop = (): void => {};
export const stopUploadLoop = (): void => {};
