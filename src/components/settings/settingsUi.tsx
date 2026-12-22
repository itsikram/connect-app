import React, {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  findNodeHandle,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../../contexts/ThemeContext';
import VoiceTextInput from '../VoiceTextInput';
import {
  CAN_INSET_SHADOW,
  GLASS_PROMINENT_SHEEN,
  GLASS_RADIUS,
  glassGradient,
  glassLiteRaised,
  glassPalette,
  glassRimShadow,
  glassShadow,
} from '../../theme/glass';
import GlassSwitch from '../glass/GlassSwitch';
import { GlassIconTile, glassGlyph } from '../glass/GlassList';
import { useSettingsFocusTarget } from './settingsFocus';

export const SettingsScrollContext =
  createContext<React.RefObject<ScrollViewInstance | null> | null>(null);

export type SettingsSaveBar = { saving: boolean; onSave: () => void; onUndo: () => void };

/** Lets a page with text to type show the Save bar at the bottom of the screen. */
export const SettingsSaveBarContext = createContext<(bar: SettingsSaveBar | null) => void>(
  () => {},
);

/**
 * The shared pieces of every settings screen, matching the website
 * (web/src/components/setting/settingUi.js): cards of one-line rows, each
 * with a "?" that explains it. Switches and choices save at once through
 * useSettingSaver; only text to type has a Save button.
 *
 * Looks like iOS 26 settings (DESIGN.md): inset grouped lite-glass cards,
 * radius 26, the group title above the card, hairlines inset from the
 * left, icon tiles, capsule controls and the Liquid Glass switch.
 */

/** Raised capsule look for a glass button / chip on the solid fallback. */
const glassControl = (isDarkMode: boolean) => {
  const glass = glassPalette(isDarkMode);
  const rim = glassRimShadow(isDarkMode);
  const drop = (glassShadow(isDarkMode, 'low') as { boxShadow?: string }).boxShadow;
  return {
    backgroundColor: glass.fallback.button,
    borderColor: glass.hairline,
    backgroundImage: glassGradient(glass.sheen),
    ...(drop || rim ? { boxShadow: [drop, rim].filter(Boolean).join(', ') } : null),
  } as any;
};

/** Text-field fill with only a bright top edge (no visible border). */
const glassField = (isDarkMode: boolean) => {
  const glass = glassPalette(isDarkMode);
  return {
    backgroundColor: glass.field,
    borderColor: 'transparent',
    ...(CAN_INSET_SHADOW && !isDarkMode
      ? { boxShadow: `inset 0px 1px 0px 0px ${glass.highlight}` }
      : null),
  } as any;
};

export type SaveStatus = '' | 'saving' | 'saved';

/** A group of rows with an optional small title. */
export const SettingsCard = ({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) => {
  const { isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const line = glass.hairline;
  const rows = React.Children.toArray(children);
  const { ref, glow } = useSettingsFocusTarget(title, true);
  // The search target (scroll + glow) is the group, so its title shows too;
  // the glow itself lights the card.
  return (
    <View ref={ref} collapsable={false} style={styles.cardGroup}>
      {title ? (
        <Text
          style={[styles.cardTitle, { color: glass.muted }]}
          accessibilityRole="header"
        >
          {title}
        </Text>
      ) : null}
      <View style={[styles.card, glassLiteRaised(isDarkMode, GLASS_RADIUS.card)]}>
        {glow}
        {rows.map((row, index) => (
          <View
            key={(row as React.ReactElement).key ?? index}
            style={index ? [styles.divided, { borderTopColor: line }] : undefined}
          >
            {row}
          </View>
        ))}
      </View>
    </View>
  );
};

type RowProps = {
  label: string;
  /** One or two plain sentences, opened by the "?" next to the label. */
  tip?: string;
  status?: SaveStatus;
  /** Short state under the label, such as "Allowed". */
  note?: string;
  noteColor?: string;
  icon?: string;
  /** Puts the control under the label instead of beside it. */
  stacked?: boolean;
  /** What the header search calls this row, when its label can change. */
  focusName?: string;
  children?: React.ReactNode;
};

export const SettingsRow = ({
  label,
  tip,
  status,
  note,
  noteColor,
  icon,
  stacked,
  focusName,
  children,
}: RowProps) => {
  const { colors } = useTheme();
  const [tipOpen, setTipOpen] = useState(false);
  const { ref, glow } = useSettingsFocusTarget(focusName || label);
  const saveNote = status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : '';
  return (
    <View ref={ref} collapsable={false} style={styles.row}>
      {glow}
      <View style={[styles.rowLine, stacked && styles.rowLineStacked]}>
        {icon ? (
          <GlassIconTile style={styles.rowIcon} glyph={glassGlyph(icon)}>
            {glassGlyph(icon) ? undefined : <Icon name={icon} size={18} color="#FFFFFF" />}
          </GlassIconTile>
        ) : null}
        <View style={styles.rowHead}>
          <View style={styles.labelLine}>
            <Text style={[styles.rowLabel, { color: colors.text.primary }]}>{label}</Text>
            {tip ? (
              <TouchableOpacity
                onPress={() => setTipOpen(open => !open)}
                hitSlop={12}
                style={[
                  styles.tipButton,
                  { borderColor: tipOpen ? colors.primary : colors.text.secondary },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Help: ${label}`}
                accessibilityState={{ expanded: tipOpen }}
              >
                <Text
                  style={[
                    styles.tipMark,
                    { color: tipOpen ? colors.primary : colors.text.secondary },
                  ]}
                  allowFontScaling={false}
                >
                  ?
                </Text>
              </TouchableOpacity>
            ) : null}
            {status === undefined ? null : (
              // Always keeps its space, so the rows never move under the finger.
              <View
                style={styles.saveNote}
                accessible={Boolean(saveNote)}
                accessibilityLabel={saveNote}
                accessibilityLiveRegion="polite"
              >
                {status === 'saving' ? (
                  <ActivityIndicator size={14} color={colors.primary} />
                ) : status === 'saved' ? (
                  <Icon name="check" size={18} color={colors.primary} />
                ) : null}
              </View>
            )}
          </View>
          {note ? (
            <Text style={[styles.rowNote, { color: noteColor || colors.text.secondary }]}>
              {note}
            </Text>
          ) : null}
        </View>
        {!stacked && children ? <View style={styles.rowControl}>{children}</View> : null}
      </View>
      {tip && tipOpen ? (
        <Text
          style={[styles.tip, { color: colors.text.secondary }]}
          accessibilityLiveRegion="polite"
        >
          {tip}
        </Text>
      ) : null}
      {stacked && children ? <View style={styles.rowBelow}>{children}</View> : null}
    </View>
  );
};

export const SettingsSwitchRow = ({
  label,
  tip,
  status,
  icon,
  focusName,
  value,
  onValueChange,
  disabled,
}: Pick<RowProps, 'label' | 'tip' | 'status' | 'icon' | 'focusName'> & {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) => {
  return (
    <SettingsRow label={label} tip={tip} status={status} icon={icon} focusName={focusName}>
      <GlassSwitch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityHint={tip}
      />
    </SettingsRow>
  );
};

type Option = { label: string; value: string };

/** A few short choices side by side. */
export const SettingsChoiceRow = ({
  label,
  tip,
  status,
  value,
  options,
  onChange,
}: Pick<RowProps, 'label' | 'tip' | 'status'> & {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) => {
  const { colors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const perLine = Math.min(options.length, 3);
  // One line is a capsule (a segmented control); wrapped lines get corners.
  const oneLine = options.length <= perLine;
  return (
    <SettingsRow label={label} tip={tip} status={status} stacked>
      <View
        style={[
          styles.choices,
          { backgroundColor: glass.field, borderRadius: oneLine ? 999 : 20 },
        ]}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
      >
        {options.map(option => {
          const active = option.value === value;
          return (
            <TouchableOpacity
              key={option.value}
              style={[
                styles.choice,
                { width: `${100 / perLine}%`, borderRadius: oneLine ? 999 : 17 },
                active && glassControl(isDarkMode),
                active && !isDarkMode && { backgroundColor: '#FFFFFF' },
              ]}
              onPress={() => {
                if (!active) onChange(option.value);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={option.label}
            >
              <Text
                style={[
                  styles.choiceText,
                  { color: active ? colors.text.primary : glass.muted },
                  active && styles.choiceTextActive,
                ]}
                numberOfLines={1}
              >
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SettingsRow>
  );
};

/** One of several longer choices: shows the current one, opens the list. */
export const SettingsSelectRow = ({
  label,
  tip,
  status,
  value,
  options,
  onChange,
  accessory,
}: Pick<RowProps, 'label' | 'tip' | 'status'> & {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  accessory?: React.ReactNode;
}) => {
  const { colors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const [open, setOpen] = useState(false);
  const selected = options.find(option => option.value === value);
  return (
    <SettingsRow label={label} tip={tip} status={status} stacked>
      <View style={styles.selectLine}>
        <View
          style={[styles.select, glassField(isDarkMode)]}
        >
          <TouchableOpacity
            style={styles.selectHead}
            onPress={() => setOpen(prev => !prev)}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${selected?.label || 'not set'}`}
            accessibilityHint={tip}
            accessibilityState={{ expanded: open }}
          >
            <Text style={[styles.selectText, { color: colors.text.primary }]}>
              {selected?.label || 'Choose'}
            </Text>
            <Icon
              name={open ? 'expand-less' : 'expand-more'}
              size={22}
              color={colors.text.secondary}
            />
          </TouchableOpacity>
          {open
            ? options.map(option => {
                const active = option.value === value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[styles.option, { borderTopColor: glass.hairline }]}
                    onPress={() => {
                      setOpen(false);
                      if (!active) onChange(option.value);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={option.label}
                  >
                    <Text
                      style={[
                        styles.selectText,
                        { color: active ? colors.primary : colors.text.primary },
                      ]}
                    >
                      {option.label}
                    </Text>
                    {active ? <Icon name="check" size={18} color={colors.primary} /> : null}
                  </TouchableOpacity>
                );
              })
            : null}
        </View>
        {accessory}
      </View>
    </SettingsRow>
  );
};

/** A text box with its label and help. */
export const SettingsTextRow = ({
  label,
  tip,
  ...input
}: Pick<RowProps, 'label' | 'tip'> & React.ComponentProps<typeof SettingsInput>) => (
  <SettingsRow label={label} tip={tip} stacked>
    <SettingsInput {...input} accessibilityLabel={label} accessibilityHint={tip} />
  </SettingsRow>
);

/** A small button that sits at the end of a row. */
export const SettingsButton = ({
  title,
  onPress,
  tone = 'plain',
  disabled,
  accessibilityLabel,
  accessibilityHint,
}: {
  title: string;
  onPress: () => void;
  tone?: 'plain' | 'primary' | 'danger';
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) => {
  const { colors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const look = {
    plain: { ...glassControl(isDarkMode), color: colors.text.primary },
    primary: {
      ...prominentFill(colors.primary),
      color: colors.onPrimary,
    },
    danger: {
      ...glassControl(isDarkMode),
      color: glass.destructive,
    },
  }[tone];
  const { color: textColor, ...fill } = look;
  return (
    <TouchableOpacity
      style={[styles.smallButton, fill, { opacity: disabled ? 0.5 : 1 }]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled) }}
    >
      <Text style={[styles.smallButtonText, { color: textColor }]}>{title}</Text>
    </TouchableOpacity>
  );
};

/** A row that opens another page. */
export const SettingsLinkRow = ({ label, onPress }: { label: string; onPress: () => void }) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={styles.linkRow} onPress={onPress} accessibilityRole="button">
      <Text style={[styles.linkText, { color: colors.primary }]}>{label}</Text>
      <Icon name="chevron-right" size={20} color={colors.primary} />
    </TouchableOpacity>
  );
};

/** Small buttons next to each other under a row or form. */
export const SettingsButtons = ({ children }: { children: React.ReactNode }) => (
  <View style={styles.buttons}>{children}</View>
);

export const SettingsInput = ({
  value,
  onChangeText,
  placeholder,
  icon,
  prefix,
  secureTextEntry,
  editable = true,
  keyboardType = 'default',
  autoCapitalize,
  accessibilityLabel,
  accessibilityHint,
  voiceEnabled = true,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  icon?: string;
  prefix?: string;
  secureTextEntry?: boolean;
  editable?: boolean;
  keyboardType?: 'default' | 'email-address' | 'numeric' | 'phone-pad';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  accessibilityLabel?: string;
  accessibilityHint?: string;
  voiceEnabled?: boolean;
}) => {
  const { colors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  const inputRef = useRef<React.ElementRef<typeof VoiceTextInput>>(null);
  const settingsScrollRef = useContext(SettingsScrollContext);
  const insets = useSafeAreaInsets();
  const keyboardOffset = useMemo(() => {
    const EXTRA_KEYBOARD_OFFSET = 45;
    const baseOffset = Platform.OS === 'ios' ? 88 : 52;
    return baseOffset + insets.bottom + EXTRA_KEYBOARD_OFFSET;
  }, [insets.bottom]);

  const handleFocus = () => {
    const input = inputRef.current;
    const scrollView = settingsScrollRef?.current;
    const inputNode = input ? findNodeHandle(input) : null;
    if (!scrollView || !inputNode) return;

    setTimeout(() => {
      const activeScrollView = settingsScrollRef?.current as
        | (ScrollViewInstance & {
            scrollResponderScrollNativeHandleToKeyboard?: (
              nodeHandle: number,
              additionalOffset: number,
              preventNegativeScrollOffset: boolean,
            ) => void;
          })
        | null;
      if (!activeScrollView || !inputNode) return;
      activeScrollView.scrollResponderScrollNativeHandleToKeyboard?.(
        inputNode,
        keyboardOffset,
        true,
      );
    }, 100);
  };

  return (
    <View
      style={[
        styles.inputRow,
        glassField(isDarkMode),
        { opacity: editable ? 1 : 0.7 },
      ]}
    >
      {prefix ? (
        <Text style={[styles.prefix, { color: colors.text.secondary }]}>
          {prefix}
        </Text>
      ) : icon ? (
        <Icon
          name={icon}
          size={18}
          color={colors.gray[400]}
          style={styles.inputIcon}
        />
      ) : null}
      <VoiceTextInput
        ref={inputRef}
        style={[styles.input, { color: colors.text.primary }]}
        value={value}
        onChangeText={onChangeText}
        onFocus={handleFocus}
        placeholder={placeholder}
        placeholderTextColor={glass.muted}
        secureTextEntry={secureTextEntry}
        editable={editable}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        voiceEnabled={voiceEnabled && !secureTextEntry && keyboardType === 'default'}
      />
    </View>
  );
};

export const SettingsPrimaryButton = ({
  title,
  onPress,
  loading,
  disabled,
  loadingTitle,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  loadingTitle?: string;
}) => {
  const { colors } = useTheme();
  const isDisabled = disabled || loading;
  return (
    <TouchableOpacity
      style={[
        styles.primaryButton,
        prominentFill(colors.primary),
        { opacity: isDisabled ? 0.6 : 1 },
      ]}
      onPress={onPress}
      disabled={isDisabled}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={colors.text.inverse}
          style={{ marginRight: 8 }}
        />
      ) : null}
      <Text style={[styles.buttonText, { color: colors.text.inverse }]}>
        {loading ? loadingTitle || 'Saving…' : title}
      </Text>
    </TouchableOpacity>
  );
};

export const SettingsSecondaryButton = ({
  title,
  onPress,
  disabled,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) => {
  const { colors, isDarkMode } = useTheme();
  const glass = glassPalette(isDarkMode);
  return (
    <TouchableOpacity
      style={[
        styles.secondaryButton,
        glassControl(isDarkMode),
        { opacity: disabled ? 0.6 : 1 },
      ]}
      onPress={onPress}
      disabled={disabled}
    >
      <Text
        style={[styles.secondaryButtonText, { color: colors.text.primary }]}
      >
        {title}
      </Text>
    </TouchableOpacity>
  );
};

/** Brand-tinted capsule with the white top sheen (prominent glass). */
function prominentFill(color: string) {
  return {
    backgroundColor: color,
    borderColor: color,
    backgroundImage: glassGradient(GLASS_PROMINENT_SHEEN),
    ...(CAN_INSET_SHADOW
      ? { boxShadow: 'inset 0px 1px 0px 0px rgba(255, 255, 255, 0.35)' }
      : null),
  } as any;
}

const styles = StyleSheet.create({
  cardGroup: {
    marginBottom: 18,
  },
  card: {
    // Hairlines between rows run from the text to the right edge (iOS).
    paddingLeft: 16,
    paddingVertical: 2,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 18,
    marginBottom: 7,
    letterSpacing: 0.1,
  },
  divided: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  row: {
    paddingVertical: 7,
    paddingRight: 16,
  },
  rowLine: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
  },
  rowLineStacked: {
    minHeight: 26,
  },
  rowIcon: {
    marginRight: 12,
  },
  rowHead: {
    flex: 1,
    minWidth: 0,
  },
  labelLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowLabel: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  rowNote: {
    fontSize: 13,
    marginTop: 2,
  },
  rowControl: {
    marginLeft: 12,
    flexShrink: 0,
  },
  rowBelow: {
    marginTop: 4,
  },
  tipButton: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.25,
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tipMark: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700',
  },
  tip: {
    fontSize: 14,
    lineHeight: 20,
    paddingTop: 2,
    paddingBottom: 6,
  },
  saveNote: {
    width: 18,
    height: 18,
    marginLeft: 'auto',
    alignItems: 'center',
    justifyContent: 'center',
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 3,
  },
  choice: {
    minHeight: 38,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  choiceText: {
    fontSize: 15,
    fontWeight: '500',
  },
  choiceTextActive: {
    fontWeight: '700',
  },
  selectLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  select: {
    flex: 1,
    borderRadius: 22,
    overflow: 'hidden',
  },
  selectHead: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  selectText: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 8,
    marginRight: 8,
  },
  option: {
    minHeight: 46,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  smallButton: {
    minHeight: 40,
    borderRadius: GLASS_RADIUS.button,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  linkRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  linkText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    paddingVertical: 10,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: GLASS_RADIUS.input,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 44,
    paddingHorizontal: 16,
  },
  prefix: {
    fontSize: 16,
    fontWeight: '600',
    marginRight: 6,
  },
  inputIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 10,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: GLASS_RADIUS.button,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    marginTop: 8,
  },
  secondaryButton: {
    minHeight: 44,
    borderRadius: GLASS_RADIUS.button,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start',
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
