import { useCallback } from 'react';
import { useSelector } from 'react-redux';
import type { RootState } from '../../store';
import type { LanPerson } from '../../lib/lan/hub';

/**
 * A phone nearby says itself who its owner is. For somebody I already chat with,
 * the name and picture come from my own list, so nobody can stand in for a
 * friend under another name.
 */
export const useKnownPeople = () => {
  const chats = useSelector((state: RootState) => state.chat.chats);
  return useCallback(
    (person: LanPerson): LanPerson => {
      const mine = chats.find((chat) => String(chat.person?._id) === person.profileId)?.person;
      return mine?.fullName ? { ...person, name: mine.fullName, pic: mine.profilePic || person.pic } : person;
    },
    [chats],
  );
};
