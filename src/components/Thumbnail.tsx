import React from 'react';
import { Image, ImageProps } from 'react-native';
import { useThumbnail } from '../lib/mediaThumbnails';

/** A video's or song's picture: the copy on the phone when there is one. */
export function Thumbnail({ uri, ...props }: { uri?: string } & Omit<ImageProps, 'source'>) {
  const source = useThumbnail(uri);
  return source.uri ? (
    <Image {...props} source={{ uri: source.uri }} onError={source.onError} />
  ) : null;
}
