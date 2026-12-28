// The files of a chat on this phone, for lib/lan/files.ts.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import type { LanFileSystem } from './files';

const folder = () => {
  const dir = new Directory(Paths.document, 'nearby-chat');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};

export const phoneFiles: LanFileSystem = {
  async size(uri) {
    return new File(uri).size || 0;
  },
  async read(uri, at, length) {
    const handle = new File(uri).open(FileMode.ReadOnly);
    try {
      handle.offset = at;
      return await handle.readBytes(length);
    } finally {
      handle.close();
    }
  },
  async create(name) {
    const file = new File(folder(), name);
    file.create({ overwrite: true });
    return file.uri;
  },
  async append(uri, bytes) {
    const handle = new File(uri).open(FileMode.Append);
    try {
      await handle.writeBytes(bytes);
    } finally {
      handle.close();
    }
  },
  async rename(uri, name) {
    const target = new File(folder(), name);
    if (target.exists) target.delete();
    const file = new File(uri);
    file.moveSync(target);
    return target.uri;
  },
  async remove(uri) {
    const file = new File(uri);
    if (file.exists) file.delete();
  },
};

/** The same file after an update: an iPhone gives the app's folder a new path then. */
export const placeNow = (uri: string): string => {
  const name = /^file:.*\/nearby-chat\/([^/]+)$/.exec(uri)?.[1];
  if (!name) return uri;
  try {
    return new File(folder(), decodeURIComponent(name)).uri;
  } catch {
    return uri;
  }
};

/** A photo or voice note that is sent over the network: kept, because the picker's own copy goes. */
export const keepForChat = async (uri: string, name: string): Promise<string> => {
  const target = new File(folder(), name);
  if (target.exists) target.delete();
  new File(uri).copySync(target);
  return target.uri;
};
