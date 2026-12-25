import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTabBarScroll } from '../../contexts/HeaderVisibilityContext';
import { useTheme } from '../../contexts/ThemeContext';
import Icon from 'react-native-vector-icons/MaterialIcons';
import VoiceTextInput from '../../components/VoiceTextInput';
import { ToolHeader, useStoredList } from './toolShared';
import { glassFill, glassHairline } from '../../theme/glass';
import GlassBackground from '../../components/glass/GlassBackground';

type Card = { id: number; front: string; back: string; createdAt: string };
type Deck = { id: number; name: string; cards: Card[]; createdAt: string };

const ACCENT = '#057A97';

const Flashcards = () => {
  const tabBarScroll = useTabBarScroll();
  const navigation = useNavigation();
  const { colors } = useTheme();
  const [decks, setDecks] = useStoredList<Deck>('flashcardsApp');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showDeckForm, setShowDeckForm] = useState(false);
  const [deckName, setDeckName] = useState('');
  const [showCardForm, setShowCardForm] = useState(false);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');

  const deck = useMemo(() => decks.find((item) => item.id === selectedId) || null, [decks, selectedId]);
  const card = deck && deck.cards.length > 0 ? deck.cards[Math.min(index, deck.cards.length - 1)] : null;

  const inputStyle = [styles.input, { color: colors.text.primary, backgroundColor: glassFill(colors.surface.secondary), borderColor: glassHairline(colors) }];

  const createDeck = () => {
    const name = deckName.trim();
    if (!name) return;
    const next: Deck = { id: Date.now(), name, cards: [], createdAt: new Date().toISOString() };
    setDecks((current) => [...current, next]);
    setDeckName('');
    setShowDeckForm(false);
    selectDeck(next.id);
  };

  const selectDeck = (id: number) => {
    setSelectedId(id);
    setIndex(0);
    setFlipped(false);
    setShowCardForm(false);
  };

  const deleteDeck = (id: number) => {
    Alert.alert('Delete deck', 'Are you sure you want to delete this deck?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setDecks((current) => current.filter((item) => item.id !== id));
          if (selectedId === id) setSelectedId(null);
        },
      },
    ]);
  };

  const addCard = () => {
    if (!deck || !front.trim() || !back.trim()) return;
    const next: Card = { id: Date.now(), front: front.trim(), back: back.trim(), createdAt: new Date().toISOString() };
    setDecks((current) => current.map((item) => (item.id === deck.id ? { ...item, cards: [...item.cards, next] } : item)));
    setFront('');
    setBack('');
    setShowCardForm(false);
  };

  const deleteCard = (cardId: number) => {
    if (!deck) return;
    const remaining = deck.cards.filter((item) => item.id !== cardId);
    setDecks((current) => current.map((item) => (item.id === deck.id ? { ...item, cards: remaining } : item)));
    if (index >= remaining.length) setIndex(Math.max(0, remaining.length - 1));
    setFlipped(false);
  };

  const step = (delta: number) => {
    if (!deck || deck.cards.length === 0) return;
    setIndex((current) => (current + delta + deck.cards.length) % deck.cards.length);
    setFlipped(false);
  };

  const cardForm = (
    <View style={styles.form}>
      <VoiceTextInput value={front} onChangeText={setFront} placeholder="Front of card..." placeholderTextColor={colors.text.tertiary} style={inputStyle} accessibilityLabel="Front of card" />
      <VoiceTextInput value={back} onChangeText={setBack} placeholder="Back of card..." placeholderTextColor={colors.text.tertiary} style={inputStyle} accessibilityLabel="Back of card" />
      <View style={styles.row}>
        <Pill label="Add Card" onPress={addCard} color={ACCENT} filled />
        <Pill label="Cancel" onPress={() => setShowCardForm(false)} color={colors.text.primary} />
      </View>
    </View>
  );

  return (
    <GlassBackground>
    <SafeAreaView edges={['left', 'right', 'bottom']} style={[styles.safe, { backgroundColor: 'transparent' }]}>
      <KeyboardAvoidingView style={styles.safe} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView {...tabBarScroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <ToolHeader
            title="Flashcards"
            onBack={() => navigation.goBack()}
            right={<Pill label={showDeckForm ? 'Cancel' : '+ New Deck'} onPress={() => setShowDeckForm((value) => !value)} color={ACCENT} filled />}
          />

          {showDeckForm && (
            <View style={[styles.form, styles.inline]}>
              <VoiceTextInput
                value={deckName}
                onChangeText={setDeckName}
                onSubmitEditing={createDeck}
                placeholder="Deck name..."
                placeholderTextColor={colors.text.tertiary}
                style={[inputStyle, styles.flex]}
                returnKeyType="done"
                accessibilityLabel="Deck name"
              />
              <Pill label="Create" onPress={createDeck} color={ACCENT} filled />
            </View>
          )}

          {decks.length === 0 ? (
            <Text style={[styles.muted, { color: colors.text.secondary }]}>No decks yet. Create one!</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.deckList}>
              {decks.map((item) => {
                const active = item.id === selectedId;
                return (
                  <TouchableOpacity
                    key={item.id}
                    onPress={() => selectDeck(item.id)}
                    onLongPress={() => deleteDeck(item.id)}
                    style={[styles.deck, { borderColor: active ? colors.primary : glassHairline(colors), backgroundColor: active ? ACCENT + '22' : glassFill(colors.surface.secondary) }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityHint="Long press to delete"
                  >
                    <Text style={[styles.deckName, { color: colors.text.primary }]} numberOfLines={1}>{item.name}</Text>
                    <Text style={[styles.deckCount, { color: colors.text.secondary }]}>{item.cards.length} cards</Text>
                    <TouchableOpacity onPress={() => deleteDeck(item.id)} accessibilityRole="button" accessibilityLabel={`Delete deck ${item.name}`}>
                      <Text style={[styles.deleteLink, { color: colors.status.error }]}>Delete</Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          <View style={styles.main}>
            {!deck ? (
              <Empty icon="psychology" title="No deck selected" text="Select a deck above or create a new one" />
            ) : showCardForm ? (
              cardForm
            ) : !card ? (
              <>
                <Empty icon="content-copy" title="No cards yet" text="Add your first card to get started!" />
                <Pill label="+ Add Card" onPress={() => setShowCardForm(true)} color={ACCENT} filled />
              </>
            ) : (
              <>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setFlipped((value) => !value)}
                  style={[styles.card, { backgroundColor: flipped ? ACCENT : glassFill(colors.surface.secondary), borderColor: flipped ? colors.primary : glassHairline(colors) }]}
                  accessibilityRole="button"
                  accessibilityHint="Tap to flip the card"
                >
                  <Text style={[styles.cardSide, { color: flipped ? '#FFFFFF' : colors.text.secondary }]}>{flipped ? 'BACK' : 'FRONT'}</Text>
                  <Text style={[styles.cardText, { color: flipped ? '#FFFFFF' : colors.text.primary }]}>{flipped ? card.back : card.front}</Text>
                </TouchableOpacity>
                <View style={styles.row}>
                  <Pill label="← Prev" onPress={() => step(-1)} color={colors.text.primary} />
                  <Pill label={flipped ? 'Show Front' : 'Flip Card'} onPress={() => setFlipped((value) => !value)} color={ACCENT} filled />
                  <Pill label="Next →" onPress={() => step(1)} color={colors.text.primary} />
                </View>
                <Text style={[styles.muted, { color: colors.text.secondary }]}>
                  Card {Math.min(index, deck.cards.length - 1) + 1} of {deck.cards.length}
                </Text>
                <View style={styles.row}>
                  <Pill label="+ Add Card" onPress={() => setShowCardForm(true)} color={ACCENT} filled />
                  <Pill label="Delete Card" onPress={() => deleteCard(card.id)} color={colors.status.error} />
                </View>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </GlassBackground>
  );
};

const Pill = ({ label, onPress, color, filled }: { label: string; onPress: () => void; color: string; filled?: boolean }) => {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.pill, filled ? { backgroundColor: color, borderColor: color } : { backgroundColor: glassFill(colors.surface.secondary), borderColor: glassHairline(colors) }]}
      accessibilityRole="button"
    >
      <Text style={[styles.pillText, { color: filled ? '#FFFFFF' : color }]}>{label}</Text>
    </TouchableOpacity>
  );
};

const Empty = ({ icon, title, text }: { icon: string; title: string; text: string }) => {
  const { colors } = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={52} color={colors.primary} style={styles.emptyIcon} />
      <Text style={[styles.emptyTitle, { color: colors.text.primary }]}>{title}</Text>
      <Text style={[styles.muted, { color: colors.text.secondary }]}>{text}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 120 },
  form: { gap: 10, alignSelf: 'stretch', marginBottom: 16 },
  inline: { flexDirection: 'row', alignItems: 'center' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, fontSize: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  deckList: { gap: 10, paddingBottom: 6 },
  deck: { width: 150, borderWidth: 1, borderRadius: 12, padding: 12, gap: 4 },
  deckName: { fontSize: 16, fontWeight: '700' },
  deckCount: { fontSize: 13 },
  deleteLink: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  main: { alignItems: 'center', gap: 16, marginTop: 20 },
  card: { alignSelf: 'stretch', minHeight: 220, borderWidth: 1, borderRadius: 16, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 12 },
  cardSide: { fontSize: 12, fontWeight: '700', letterSpacing: 2 },
  cardText: { fontSize: 24, fontWeight: '600', textAlign: 'center' },
  pill: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10 },
  pillText: { fontSize: 14, fontWeight: '600' },
  muted: { fontSize: 14, textAlign: 'center' },
  empty: { alignItems: 'center', paddingVertical: 32 },
  emptyIcon: { marginBottom: 12 },
  emptyTitle: { fontSize: 22, fontWeight: '700', marginBottom: 8 },
});

export default Flashcards;
