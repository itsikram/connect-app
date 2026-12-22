// Google Play updates the app: it may not download or install anything itself.
type Original = typeof import('./appUpdate');

export type { AppInfo } from './appUpdate';
export const isAppUpdateSupported: Original['isAppUpdateSupported'] = () => false;
export const getAppInfo: Original['getAppInfo'] = async () => null;
export const canInstallPackages: Original['canInstallPackages'] = async () => false;
