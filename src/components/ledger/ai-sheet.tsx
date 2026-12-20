import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, ledgerStyles, LedgerSheet, PrimaryButton } from '@/components/ledger/ledger-ui';
import { Colors } from '@/constants/theme';
import { KITCHEN_MEMBERS } from '@/constants/members';
import type { EntryInput } from '@/context/ledger-context';
import {
  categoriesOf,
  cleanAiEntries,
  formatMoney,
  type AiLedgerEntry,
  type LedgerSettings,
  type MemberId,
} from '@/data/ledger';
import { LedgerAiError, parseLedgerText } from '@/services/ledger-ai';

const EXAMPLES = ['昨天晚饭 38.6，我付的 AA', '打车 12 刀，超市 86.4', '今天收到红包 200'];

/** 智能记账：一句话或一张小票 → AI 拆成账目 → 预览确认后再记 */
export function AiSheet({
  visible, settings, today, me, onClose, onAdd,
}: {
  visible: boolean;
  settings: LedgerSettings;
  today: string;
  me: MemberId;
  onClose: () => void;
  onAdd: (entries: EntryInput[], newCategories: { out: string[]; in: string[] }) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [image, setImage] = useState<{ uri: string; dataUrl: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<AiLedgerEntry[] | null>(null);

  useEffect(() => {
    if (!visible) return;
    setText('');
    setImage(null);
    setBusy(false);
    setSaving(false);
    setError(null);
    setResults(null);
  }, [visible]);

  async function pick(source: 'camera' | 'library') {
    setError(null);
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setError('需要相机权限才能拍小票。');
        return;
      }
    }
    const result = source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.55 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: 0.55 });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (!asset?.base64) {
      setError('读不出这张图片，换一张试试。');
      return;
    }
    setImage({ uri: asset.uri, dataUrl: `data:${asset.mimeType ?? 'image/jpeg'};base64,${asset.base64}` });
  }

  async function analyze() {
    if (busy || (!text.trim() && !image)) return;
    setBusy(true);
    setError(null);
    try {
      const raw = await parseLedgerText({
        text: text.trim(),
        images: image ? [image.dataUrl] : [],
        today,
        me,
        names: { a: KITCHEN_MEMBERS[0].name, b: KITCHEN_MEMBERS[1].name },
        settings,
        categories: { out: categoriesOf('out', settings), in: categoriesOf('in', settings) },
      });
      const cleaned = cleanAiEntries(raw, { today, me, settings });
      if (cleaned.length === 0) setError('没识别出账目，换个说法试试，比如「昨天晚饭 38.6」。');
      else setResults(cleaned);
    } catch (e) {
      const reason = e instanceof LedgerAiError ? e.reason : 'failed';
      setError(reason === 'not-configured' ? '服务器还没配置 OPENAI_API_KEY，先手动记账。'
        : reason === 'rate-limited' ? '请求太频繁，等一会儿再试。' : '识别失败了，再试一次。');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!results || results.length === 0) return;
    setSaving(true);
    setError(null);
    const newCategories = { out: [] as string[], in: [] as string[] };
    for (const r of results) {
      if (r.isNewCategory && !newCategories[r.type].includes(r.category)) newCategories[r.type].push(r.category);
    }
    try {
      await onAdd(
        results.map((r) => ({
          type: r.type, amount: r.amount, currency: r.currency, category: r.category, note: r.note,
          date: r.date, by: r.by, split: r.split, ratio: null, ai: true,
        })),
        newCategories
      );
    } catch {
      setError('没保存成功，检查一下网络再试。');
      setSaving(false);
    }
  }

  return (
    <LedgerSheet
      visible={visible}
      title="智能记账"
      onClose={onClose}
      footer={results
        ? <PrimaryButton label={`记下这 ${results.length} 笔`} onPress={() => void confirm()} busy={saving} disabled={results.length === 0} />
        : <PrimaryButton label="识别" onPress={() => void analyze()} busy={busy} disabled={!text.trim() && !image} />}>
      {results ? (
        <>
          <Text style={ledgerStyles.hint}>AI 识别的结果，不对的可以删掉，记下之后还能在列表里修改。</Text>
          {results.map((r, index) => (
            <Card key={index}>
              <View style={styles.resultTop}>
                <Text style={[styles.amount, r.type === 'in' && styles.amountIn]}>
                  {r.type === 'in' ? '+' : '−'}{formatMoney(r.amount, r.currency)}
                </Text>
                <Chip label="删除" danger onPress={() => setResults((current) => (current ? current.filter((_, i) => i !== index) : current))} />
              </View>
              <Text style={styles.resultLine}>{r.category}{r.isNewCategory ? '（新分类）' : ''} · {r.note || '无备注'}</Text>
              <Text style={ledgerStyles.hint}>
                {r.date} · {KITCHEN_MEMBERS.find((m) => m.id === r.by)?.name}{r.type === 'out' ? (r.split ? ' · AA' : ' · 个人') : ''}
              </Text>
            </Card>
          ))}
          <Chip label="重新输入" onPress={() => setResults(null)} />
        </>
      ) : (
        <>
          <Card>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              maxLength={2000}
              placeholder="想记什么就怎么说，比如：昨天和朋友吃饭 AA 一共 86.4，打车 12 刀"
              placeholderTextColor={Colors.light.textSecondary}
              accessibilityLabel="智能记账内容"
              style={[ledgerStyles.input, styles.textarea]}
            />
            <View style={styles.chips}>
              {EXAMPLES.map((example) => <Chip key={example} label={example} onPress={() => setText(example)} />)}
            </View>
          </Card>
          <Card>
            <Text style={styles.cardTitle}>小票照片（可选）</Text>
            {image ? (
              <View style={styles.imageRow}>
                <Image source={{ uri: image.uri }} style={styles.image} accessibilityLabel="小票预览" />
                <Chip label="移除" danger onPress={() => setImage(null)} />
              </View>
            ) : (
              <View style={ledgerStyles.row}>
                <Chip label="拍照" onPress={() => void pick('camera')} />
                <Chip label="从相册选" onPress={() => void pick('library')} />
              </View>
            )}
            <Text style={ledgerStyles.hint}>照片会发送给 OpenAI 识别，小票只记合计一笔。</Text>
          </Card>
        </>
      )}
      {error ? <Text style={ledgerStyles.error}>{error}</Text> : null}
    </LedgerSheet>
  );
}

const styles = StyleSheet.create({
  textarea: { minHeight: 110, paddingTop: 12, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cardTitle: { color: Colors.light.text, fontSize: 15, fontWeight: '600' },
  imageRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  image: { width: 72, height: 72, borderRadius: 12, backgroundColor: Colors.light.backgroundElement },
  resultTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  amount: { color: Colors.light.text, fontSize: 22, fontWeight: '700' },
  amountIn: { color: Colors.light.primary },
  resultLine: { color: Colors.light.text, fontSize: 15 },
});
