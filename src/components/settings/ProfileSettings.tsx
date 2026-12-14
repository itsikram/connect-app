import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useDispatch, useSelector } from 'react-redux';
import { AuthContext } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import api, { userAPI } from '../../lib/api';
import { setProfile } from '../../reducers/profileReducer';
import type { RootState } from '../../store';
import { SettingsCard, SettingsSaveBarContext, SettingsTextRow } from './settingsUi';

const resolveProfileId = (user: any, currentProfile?: any) => {
  if (typeof currentProfile?._id === 'string' && currentProfile._id) return currentProfile._id;
  if (typeof user?.profile === 'string' && user.profile) return user.profile;
  if (typeof user?.profile?._id === 'string' && user.profile._id) return user.profile._id;
  if (typeof user?.user_id === 'string' && user.user_id) return user.user_id;
  return null;
};

type School = { name: string; degree: string };
type WorkPlace = { name: string; designation: string };

interface ProfileForm {
  firstName: string;
  surname: string;
  username: string;
  nickname: string;
  displayName: string;
  banglaName: string;
  presentAddress: string;
  permanentAddress: string;
  schools: School[];
  workPlaces: WorkPlace[];
}

const list = (...candidates: any[]) =>
  candidates.find(items => Array.isArray(items) && items.length) || [];

/** What is saved now, in the shape of the form. */
const toForm = (profile: any, user: any): ProfileForm => ({
  firstName: profile?.user?.firstName || profile?.user?.first_name || user?.firstName || '',
  surname: profile?.user?.surname || profile?.user?.last_name || user?.surname || '',
  username: profile?.username || profile?.user_name || '',
  nickname: profile?.nickname || '',
  displayName: profile?.displayName || profile?.display_name || '',
  banglaName: profile?.banglaName || '',
  presentAddress: profile?.presentAddress || profile?.present_address || '',
  permanentAddress: profile?.permanentAddress || profile?.permanent_address || '',
  schools: list(profile?.schools, profile?.education).map((item: any) => ({
    name: item?.name || '',
    degree: item?.degree || '',
  })),
  workPlaces: list(profile?.workPlaces, profile?.workplaces).map((item: any) => ({
    name: item?.name || '',
    designation: item?.designation || '',
  })),
});

const ProfileSettings = () => {
  const { colors } = useTheme();
  const { showSuccess, showError } = useToast();
  const dispatch = useDispatch();
  const { user } = useContext(AuthContext);
  const profile = useSelector((state: RootState) => state.profile) as any;
  const setSaveBar = useContext(SettingsSaveBarContext);

  const saved = useMemo(() => toForm(profile, user), [profile, user]);
  // Only what was changed here, so a profile that loads late fills the rest.
  const [edits, setEdits] = useState<Partial<ProfileForm>>({});
  const [saving, setSaving] = useState(false);
  const form: ProfileForm = { ...saved, ...edits };
  const changed = JSON.stringify(form) !== JSON.stringify(saved);

  const profileId = resolveProfileId(user, profile);
  const loaded = profile?._id === profileId && Boolean(profile?.user);
  useEffect(() => {
    if (!profileId || loaded) return;
    userAPI
      .getProfile(profileId)
      .then((response: any) => {
        if (response.data) dispatch(setProfile(response.data));
      })
      .catch((error: unknown) => console.error('Error fetching profile data:', error));
  }, [profileId, loaded, dispatch]);

  const set = (patch: Partial<ProfileForm>) => setEdits(prev => ({ ...prev, ...patch }));

  const save = async () => {
    if (saving) return;
    const firstName = form.firstName.trim();
    const username = form.username.trim();
    if (!firstName) return showError('Please enter your first name');
    if (!username) return showError('Please enter a username');
    setSaving(true);
    try {
      const response = await api.post('/profile/update', {
        ...form,
        firstName,
        username,
        schools: form.schools.filter(item => item.name.trim() || item.degree.trim()),
        workPlaces: form.workPlaces.filter(item => item.name.trim() || item.designation.trim()),
      });
      if (response.status !== 200 || !response.data) throw new Error('Unexpected response');
      dispatch(setProfile(response.data));
      setEdits({});
      showSuccess('Profile saved');
    } catch (error: any) {
      console.error('Error saving profile:', error);
      showError(
        error?.response?.data?.message || "That didn't save. Check your connection and try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  // The Save bar belongs to the screen; it always calls the newest save().
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    setSaveBar(
      changed
        ? { saving, onSave: () => void saveRef.current(), onUndo: () => setEdits({}) }
        : null,
    );
  }, [changed, saving, setSaveBar]);
  useEffect(() => () => setSaveBar(null), [setSaveBar]);

  const text = (
    name: Exclude<keyof ProfileForm, 'schools' | 'workPlaces'>,
    label: string,
    tip?: string,
    props: Partial<React.ComponentProps<typeof SettingsTextRow>> = {},
  ) => (
    <SettingsTextRow
      label={label}
      tip={tip}
      value={form[name]}
      onChangeText={value => set({ [name]: value })}
      {...props}
    />
  );

  const entries = <T extends School | WorkPlace>(
    items: T[],
    labels: { name: string; detail: string; remove: string },
    detailKey: keyof T,
    onChange: (items: T[]) => void,
  ) =>
    items.map((item, index) => {
      const change = (patch: Partial<T>) =>
        onChange(items.map((other, i) => (i === index ? { ...other, ...patch } : other)));
      return (
        <View key={index} style={styles.entry}>
          <View style={styles.entryFields}>
            <SettingsTextRow
              label={labels.name}
              value={String(item.name)}
              onChangeText={name => change({ name } as Partial<T>)}
            />
            <SettingsTextRow
              label={labels.detail}
              value={String(item[detailKey])}
              onChangeText={value => change({ [detailKey]: value } as Partial<T>)}
            />
          </View>
          <TouchableOpacity
            style={styles.remove}
            onPress={() => onChange(items.filter((_, i) => i !== index))}
            accessibilityRole="button"
            accessibilityLabel={`${labels.remove} ${index + 1}`}
          >
            <Icon name="close" size={22} color={colors.text.secondary} />
          </TouchableOpacity>
        </View>
      );
    });

  return (
    <>
      <SettingsCard title="Name">
        {text('firstName', 'First name')}
        {text('surname', 'Surname')}
        {text(
          'username',
          'Username',
          'The address of your profile: connect-bd.online/username. Nobody else can have the same one, and old links stop working if you change it.',
          { prefix: '@', autoCapitalize: 'none', voiceEnabled: false },
        )}
        {text(
          'nickname',
          'Nickname',
          'Shown in brackets after your name on your profile. People can also find you by it.',
        )}
        {text(
          'displayName',
          'Display name',
          'The name on your comments and in your own menu. Everywhere else your first name and surname are shown.',
        )}
        {text(
          'banglaName',
          'Name in Bangla',
          'Lets people who search in Bangla find you. Type it, or hold the microphone, choose Bangla and say your name.',
        )}
      </SettingsCard>

      <SettingsCard title="Address">
        {text(
          'presentAddress',
          'Where you live now',
          'Shown on your profile, and in chat info when your location is off.',
        )}
        {text(
          'permanentAddress',
          'Home address',
          'Your permanent address, for example your family home. Shown on your profile. Leave it empty to keep it private.',
        )}
      </SettingsCard>

      <SettingsCard title="Education">
        {entries(
          form.schools,
          { name: 'School', detail: 'Degree', remove: 'Remove school' },
          'degree',
          schools => set({ schools }),
        )}
        <AddButton
          label="Add school"
          onPress={() => set({ schools: [...form.schools, { name: '', degree: '' }] })}
        />
      </SettingsCard>

      <SettingsCard title="Work">
        {entries(
          form.workPlaces,
          { name: 'Company', detail: 'Job', remove: 'Remove workplace' },
          'designation',
          workPlaces => set({ workPlaces }),
        )}
        <AddButton
          label="Add workplace"
          onPress={() => set({ workPlaces: [...form.workPlaces, { name: '', designation: '' }] })}
        />
      </SettingsCard>
    </>
  );
};

const AddButton = ({ label, onPress }: { label: string; onPress: () => void }) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      style={styles.add}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon name="add" size={20} color={colors.primary} />
      <Text style={[styles.addText, { color: colors.primary }]}>{label}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  entryFields: {
    flex: 1,
  },
  remove: {
    width: 44,
    height: 44,
    marginLeft: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  add: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
  },
  addText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 6,
  },
});

export default ProfileSettings;
