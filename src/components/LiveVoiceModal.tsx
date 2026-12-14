import React from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    Animated,
    Easing,
    ActivityIndicator,
} from 'react-native';
import Modal from './SystemBarsModal';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { useTheme } from '../contexts/ThemeContext';
import { glassFill, glassHairline } from '../theme/glass';

interface LiveVoiceModalProps {
    isOpen: boolean;
    onClose: () => void;
    isActive: boolean;
    duration: number;
    isConnecting: boolean;
    role: 'sender' | 'receiver';
    connectName: string;
    onStop?: () => void;
    onEnableMicrophone?: () => void;
    microphoneEnabled?: boolean;
    microphonePending?: boolean;
    connectionQuality?: number | null;
    // Voice is actually flowing to/from the friend's device.
    isStreaming?: boolean;
    peerJoined?: boolean;
    // Receiver only: remember to turn the mic on automatically for this friend.
    autoMicrophone?: boolean;
    onToggleAutoMicrophone?: (enabled: boolean) => void;
}

const LiveVoiceModal: React.FC<LiveVoiceModalProps> = ({
    isOpen,
    onClose,
    isActive,
    duration,
    isConnecting,
    role,
    connectName,
    onStop,
    onEnableMicrophone,
    microphoneEnabled = false,
    microphonePending = false,
    connectionQuality = 4,
    isStreaming = false,
    peerJoined = false,
    autoMicrophone = false,
    onToggleAutoMicrophone,
}) => {
    const { colors: themeColors, isDarkMode } = useTheme();
    const pulseAnim = React.useRef(new Animated.Value(1)).current;

    React.useEffect(() => {
        if (isStreaming) {
            const pulseAnimation = Animated.loop(
                Animated.sequence([
                    Animated.timing(pulseAnim, {
                        toValue: 1.5,
                        duration: 2000,
                        easing: Easing.out(Easing.ease),
                        useNativeDriver: true,
                    }),
                    Animated.timing(pulseAnim, {
                        toValue: 1,
                        duration: 0,
                        useNativeDriver: true,
                    }),
                ])
            );
            pulseAnimation.start();
            return () => pulseAnimation.stop();
        }
    }, [isStreaming, pulseAnim]);

    // Joined but voice not flowing yet: the friend's device has not
    // connected (or, for the listener, has not started sending).
    const waiting = isActive && !isStreaming;
    const statusLabel = isConnecting
        ? 'Connecting...'
        : isStreaming
        ? 'Streaming'
        : waiting
        ? role === 'sender'
            ? peerJoined
                ? 'Starting your microphone...'
                : `Waiting for ${connectName || 'your friend'} to connect...`
            : `Waiting for ${connectName || 'your friend'}'s voice...`
        : 'Inactive';
    const statusColor = isConnecting || waiting ? '#ffa500' : isStreaming ? '#1DB954' : '#666';
    const connectionLabel = isStreaming
        ? 'Streaming'
        : waiting
        ? 'Waiting'
        : isConnecting
        ? 'Connecting'
        : 'Disconnected';

    const formatDuration = (seconds: number) => {
        const mins = Math.floor(seconds / 60);
        const secs = seconds % 60;
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    };

    const quality = connectionQuality || 4;
    const qualityLabel = quality >= 4 ? 'Excellent' : quality >= 3 ? 'Good' : quality >= 2 ? 'Fair' : 'Poor';
    const qualityColor = quality >= 4 ? '#1DB954' : quality >= 3 ? '#FFA500' : quality >= 2 ? '#FF6B6B' : '#FF4444';

    return (
        <Modal
            visible={isOpen}
            transparent={true}
            animationType="fade"
            onRequestClose={onClose}
        >
            <View style={styles.overlay}>
                <View style={[styles.modal, { backgroundColor: glassFill(themeColors.surface.primary) || (isDarkMode ? '#1a1a1a' : '#FFFFFF') }]}>
                    {/* Header */}
                    <View style={[styles.header, { borderBottomColor: glassHairline(themeColors) || 'rgba(255,255,255,0.1)' }]}>
                        <Text style={[styles.title, { color: themeColors.text.primary }]}>
                            Live Voice Transfer
                        </Text>
                        <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                            <Icon name="close" size={24} color={themeColors.text.secondary} />
                        </TouchableOpacity>
                    </View>

                    {/* Content */}
                    <View style={styles.content}>
                        {/* Status Container */}
                        <View style={[styles.statusContainer, { backgroundColor: glassFill(themeColors.surface.secondary) || (isDarkMode ? '#252525' : '#F5F5F5') }]}>
                            {/* Icon Container */}
                            <View style={styles.iconContainer}>
                                {isConnecting || waiting ? (
                                    <ActivityIndicator size="large" color="#ffa500" />
                                ) : isStreaming ? (
                                    <>
                                        <Icon name="volume-up" size={40} color="#1DB954" />
                                        <Animated.View
                                            style={[
                                                styles.pulse,
                                                {
                                                    transform: [{ scale: pulseAnim }],
                                                    opacity: pulseAnim.interpolate({
                                                        inputRange: [1, 1.5],
                                                        outputRange: [1, 0],
                                                    }),
                                                },
                                            ]}
                                        />
                                    </>
                                ) : (
                                    <Icon name="phone-disabled" size={40} color="#666" />
                                )}
                            </View>

                            {/* Status Text */}
                            <View style={styles.info}>
                                <Text style={[styles.statusText, { color: statusColor }]}>
                                    {statusLabel}
                                </Text>

                                {connectName && (
                                    <Text style={[styles.participant, { color: themeColors.text.secondary }]}>
                                        {role === 'sender' ? 'Sending your voice to: ' : 'Hearing: '}
                                        <Text style={{ fontWeight: '600', color: themeColors.text.primary }}>
                                            {connectName}
                                        </Text>
                                    </Text>
                                )}

                                {isActive && duration !== null && (
                                    <View style={styles.durationContainer}>
                                        <Icon name="access-time" size={20} color="#1DB954" />
                                        <Text style={styles.duration}>{formatDuration(duration)}</Text>
                                    </View>
                                )}
                            </View>
                        </View>

                        {role === 'receiver' && isActive && !microphoneEnabled && onEnableMicrophone ? (
                            <TouchableOpacity
                                style={styles.microphoneButton}
                                onPress={onEnableMicrophone}
                                disabled={microphonePending}
                            >
                                {microphonePending ? (
                                    <ActivityIndicator size="small" color="#FFFFFF" />
                                ) : (
                                    <Icon name="mic" size={20} color="#FFFFFF" />
                                )}
                                <Text style={styles.stopButtonText}>
                                    {microphonePending ? 'Turning on microphone...' : 'Turn on microphone'}
                                </Text>
                            </TouchableOpacity>
                        ) : null}

                        {role === 'receiver' && onToggleAutoMicrophone ? (
                            <TouchableOpacity
                                style={[styles.autoMicRow, { backgroundColor: glassFill(themeColors.surface.secondary) || (isDarkMode ? '#252525' : '#F5F5F5') }]}
                                onPress={() => onToggleAutoMicrophone(!autoMicrophone)}
                                activeOpacity={0.7}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: autoMicrophone }}
                            >
                                <Icon
                                    name={autoMicrophone ? 'check-box' : 'check-box-outline-blank'}
                                    size={22}
                                    color={autoMicrophone ? '#1DB954' : themeColors.text.secondary}
                                />
                                <Text style={[styles.detailText, { color: themeColors.text.secondary }]}>
                                    Auto turn on my microphone for{' '}
                                    <Text style={{ fontWeight: '600', color: themeColors.text.primary }}>
                                        {connectName || 'this friend'}
                                    </Text>
                                </Text>
                            </TouchableOpacity>
                        ) : null}

                        {isActive ? (
                            <View style={[styles.qualityWrap, { backgroundColor: glassFill(themeColors.surface.secondary) || (isDarkMode ? '#252525' : '#F5F5F5') }]}>
                                <View style={styles.qualityHeader}>
                                    <Icon name="signal-cellular-alt" size={18} color={qualityColor} />
                                    <Text style={[styles.qualityTitle, { color: themeColors.text.secondary }]}>Connection Quality</Text>
                                </View>
                                <View style={[styles.qualityBar, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)' }]}>
                                    <View style={[styles.qualityFill, { width: `${quality * 25}%`, backgroundColor: qualityColor }]} />
                                </View>
                                <Text style={[styles.qualityLabel, { color: qualityColor }]}>{qualityLabel}</Text>
                            </View>
                        ) : null}

                        {/* Details */}
                        <View style={[styles.details, { backgroundColor: glassFill(themeColors.surface.secondary) || (isDarkMode ? '#252525' : '#F5F5F5') }]}>
                            <View style={styles.detailItem}>
                                <Icon name="info" size={20} color="#1DB954" />
                                <Text style={[styles.detailText, { color: themeColors.text.secondary }]}>
                                    Two-way live voice
                                </Text>
                            </View>
                            <View style={styles.detailItem}>
                                <Icon
                                    name={isStreaming ? 'volume-up' : 'signal-cellular-alt'}
                                    size={20}
                                    color={statusColor}
                                />
                                <Text style={[styles.detailText, { color: themeColors.text.secondary }]}>
                                    Connection: {connectionLabel}
                                </Text>
                            </View>
                        </View>

                        {/* Actions */}
                        {(isActive || isConnecting) && onStop ? (
                            <TouchableOpacity
                                style={styles.stopButton}
                                onPress={onStop}
                            >
                                <Icon name="stop" size={20} color="#FFFFFF" />
                                <Text style={styles.stopButtonText}>
                                    {role === 'sender' ? 'Stop Live Voice' : 'Leave Live Voice'}
                                </Text>
                            </TouchableOpacity>
                        ) : null}
                    </View>
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    modal: {
        width: '90%',
        maxWidth: 400,
        borderRadius: 12,
        overflow: 'hidden',
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 20,
        borderBottomWidth: 1,
    },
    title: {
        fontSize: 20,
        fontWeight: '600',
    },
    closeButton: {
        padding: 5,
    },
    content: {
        padding: 20,
        gap: 20,
    },
    statusContainer: {
        alignItems: 'center',
        padding: 20,
        borderRadius: 8,
        gap: 15,
    },
    iconContainer: {
        width: 80,
        height: 80,
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative',
    },
    pulse: {
        position: 'absolute',
        width: 80,
        height: 80,
        borderRadius: 40,
        borderWidth: 2,
        borderColor: '#1DB954',
    },
    info: {
        alignItems: 'center',
        width: '100%',
    },
    statusText: {
        fontSize: 18,
        fontWeight: '600',
        marginBottom: 10,
    },
    participant: {
        fontSize: 14,
        marginBottom: 10,
        textAlign: 'center',
    },
    durationContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
    },
    duration: {
        fontSize: 24,
        fontWeight: '600',
        color: '#1DB954',
    },
    details: {
        padding: 15,
        borderRadius: 8,
        gap: 12,
    },
    qualityWrap: {
        padding: 15,
        borderRadius: 8,
        gap: 8,
    },
    qualityHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    qualityTitle: {
        fontSize: 13,
        fontWeight: '600',
    },
    qualityBar: {
        height: 6,
        borderRadius: 3,
        overflow: 'hidden',
    },
    qualityFill: {
        height: '100%',
        borderRadius: 3,
    },
    qualityLabel: {
        fontSize: 12,
        fontWeight: '600',
    },
    detailItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    detailText: {
        fontSize: 14,
        flex: 1,
    },
    stopButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#ff4d4f',
        padding: 12,
        borderRadius: 6,
        gap: 8,
    },
    microphoneButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1DB954',
        padding: 12,
        borderRadius: 6,
        gap: 8,
    },
    autoMicRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 12,
        paddingHorizontal: 15,
        borderRadius: 8,
    },
    stopButtonText: {
        color: '#FFFFFF',
        fontSize: 16,
        fontWeight: '600',
    },
});

export default LiveVoiceModal;
