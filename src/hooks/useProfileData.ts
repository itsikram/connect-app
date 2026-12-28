import { useEffect } from 'react';
import { useDispatch } from 'react-redux';
import { setProfile } from '../reducers/profileReducer';
import { userAPI } from '../lib/api';
import { isProfileOfSession } from '../lib/accountVault';
import { openProfileCache } from '../lib/profileCache';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Accept either a profileId string or a profile object with _id
export const useProfileData = (profileOrId: string | { _id?: string } | null) => {
  const dispatch = useDispatch();

  const fetchProfileData = async () => {
    try {
      const profileId = typeof profileOrId === 'string' ? profileOrId : profileOrId?._id || null;
      if (!profileId) return;
      const cache = openProfileCache(profileId);

      // What is on the phone first, so the app has it without internet: the
      // profile stored with the session, and over it the one kept by the
      // profile page, which also has changes made since.
      const [storedProfile, saved] = await Promise.all([AsyncStorage.getItem('user'), cache.read()]);
      const stored = storedProfile ? JSON.parse(storedProfile).profile : null;
      const known = stored && typeof stored === 'object' ? stored : null;
      const kept = saved?.profile && String(saved.profile._id) === String(profileId) ? saved.profile : null;
      if (known || kept) dispatch(setProfile({ ...(known || {}), ...(kept || {}) }));

      // Fetch fresh profile data from API
      const response = await userAPI.getProfile(profileId);
      if (response.data) {
        // Update Redux store with fresh data
        dispatch(setProfile(response.data));
        if (saved && String(response.data._id) === String(profileId)) {
          await cache.write({ profile: response.data });
        }

        // Update stored user data with fresh profile
        const currentUser = await AsyncStorage.getItem('user');
        if (currentUser) {
          const userData = JSON.parse(currentUser);
          if (!isProfileOfSession(userData, response.data)) return;
          userData.profile = response.data;
          await AsyncStorage.setItem('user', JSON.stringify(userData));
        }
      }
    } catch (error) {
      console.error('Error fetching profile data:', error);
      // If API call fails, we still have the stored data in Redux
    }
  };

  useEffect(() => {
    fetchProfileData();
  }, [typeof profileOrId === 'string' ? profileOrId : profileOrId?._id]);

  return { fetchProfileData };
};
