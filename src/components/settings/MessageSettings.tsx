import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation } from '@react-navigation/native';
import { useSettings } from '../../contexts/SettingsContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useToast } from '../../contexts/ToastContext';
import api from '../../lib/api';
import { glassHairline } from '../../theme/glass';
import { compatibleImagePickerOptions, normalizeImageAsset } from '../../utils/imageUpload';
import {
  SettingsButton,
  SettingsCard,
  SettingsLinkRow,
  SettingsRow,
  SettingsSwitchRow,
} from './settingsUi';
import { useSettingSaver } from './useSettingSaver';

const CHAT_BG_STORAGE_KEY = '@chat_background_image';
const MAX_BACKGROUND_BYTES = 5 * 1024 * 1024;

const MessageSettings = () => {
  const { colors } = useTheme();
  const navigation = useNavigation<any>();
  const { settings, updateSettings } = useSettings();
  const { showSuccess, showError } = useToast();
  const { save, statusOf } = useSettingSaver();
  const [uploading, setUploading] = useState(false);
  const background = settings.chatBackground || null;

  const chooseBackground = async () => {
    try {
      const result: any = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        ...compatibleImagePickerOptions,
        selectionLimit: 1,
        quality: 0.85,
      });
      const asset =
        result.canceled || !result.assets?.[0] ? null : normalizeImageAsset(result.assets[0]);
      if (!asset?.uri) return;
      if (asset.fileSize && asset.fileSize > MAX_BACKGROUND_BYTES) {
        showError('That picture is over 5 MB. Please choose a smaller one.');
        return;
      }

      setUploading(true);
      const formData: any = new FormData();
      formData.append('chatBackground', {
        uri: asset.uri,
        name: asset.fileName || 'chat-background.jpg',
        type: asset.mimeType || 'image/jpeg',
      } as any);
      const response = await api.post('setting/update', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const saved = response.data?.chatBackground;
      if (!saved) throw new Error('The server sent no picture back');
      await updateSettings({ chatBackground: saved });
      await AsyncStorage.setItem(CHAT_BG_STORAGE_KEY, saved);
      showSuccess('Chat background changed');
    } catch (error: any) {
      console.error('Error uploading background:', error);
      showError(error?.response?.data?.message || "The picture didn't upload. Please try again.");
    } finally {
      setUploading(false);
    }
  };

  const removeBackground = async () => {
    if (await save({ chatBackground: null })) {
      await AsyncStorage.removeItem(CHAT_BG_STORAGE_KEY);
    }
  };

  return (
    <>
      <SettingsCard title="In a chat">
        <SettingsSwitchRow
          label="Show when I'm typing"
          tip="The other person sees that you are typing before you send your message."
          value={settings.showIsTyping ?? settings.showTyping ?? true}
          status={statusOf('showIsTyping')}
          onValueChange={showIsTyping => void save({ showIsTyping })}
        />
        <SettingsSwitchRow
          label="Face mode"
          tip="While a chat is open, your camera reads your expression. The other person sees only the mood, like Smiling, never your camera. A new message also gets your mood as a reaction when your face changes."
          value={settings.isShareEmotion === true}
          status={statusOf('isShareEmotion')}
          onValueChange={isShareEmotion => void save({ isShareEmotion })}
        />
        <SettingsLinkRow
          label="Open the emotion detector"
          onPress={() => navigation.navigate('EmotionDetector')}
        />
      </SettingsCard>

      <SettingsCard title="Look">
        <SettingsRow
          label="Chat background"
          tip="The picture behind your messages in every chat, seen only by you. Up to 5 MB. One chat can have its own from that chat's User info."
          status={uploading ? 'saving' : statusOf('chatBackground')}
          stacked
        >
          <View style={styles.background}>
            <View style={[styles.preview, { borderColor: glassHairline(colors) }]}>
              {background ? (
                <Image
                  source={{ uri: background }}
                  style={styles.previewImage}
                  accessibilityLabel="Your chat background"
                />
              ) : null}
            </View>
            <View style={styles.backgroundButtons}>
              <SettingsButton
                title="Choose picture"
                onPress={() => void chooseBackground()}
                disabled={uploading}
              />
              {background ? (
                <SettingsButton
                  title="Use default"
                  onPress={() => void removeBackground()}
                  disabled={uploading}
                />
              ) : null}
            </View>
          </View>
        </SettingsRow>
      </SettingsCard>
    </>
  );
};

const styles = StyleSheet.create({
  background: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 4,
  },
  backgroundButtons: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // The colour chats have without a picture.
  preview: {
    width: 72,
    height: 72,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    backgroundColor: '#233336',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
});

export default MessageSettings;
