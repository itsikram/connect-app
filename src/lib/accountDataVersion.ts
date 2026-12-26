let version = 0;

/** Changes when another account comes into use (accountData.ts): copies kept in memory are the previous one's. */
export const accountDataVersion = () => version;

export const accountDataChanged = () => {
  version += 1;
};
