import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * The page a game is on. The app around it keeps clear of the status bar, and
 * on Android of the navigation bar too. The insets hook knows that; the native
 * SafeAreaView does not, and left the same gap a second time.
 */
const GamePage: React.FC<{ style?: StyleProp<ViewStyle>; children?: React.ReactNode }> = ({ style, children }) => {
  const { bottom } = useSafeAreaInsets();
  return <View style={[{ flex: 1 }, style, { paddingBottom: bottom }]}>{children}</View>;
};

export default GamePage;
