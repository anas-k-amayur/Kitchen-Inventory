import React, { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BorderRadius, Colors, Spacing, Typography } from '../constants/theme';
import { InventoryItem, SubstituteGroup } from '../types';

interface ManageSubstituteGroupsModalProps {
  visible: boolean;
  groups: readonly SubstituteGroup[];
  items: readonly InventoryItem[];
  upgradeRequired?: boolean;
  onClose: () => void;
  onCreateGroup: (name: string) => Promise<SubstituteGroup>;
  onRenameGroup: (id: string, name: string) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  onSetItemGroup: (item: InventoryItem, groupId: string | null) => Promise<void>;
}

export function ManageSubstituteGroupsModal({
  visible, groups, items, upgradeRequired = false, onClose,
  onCreateGroup, onRenameGroup, onDeleteGroup, onSetItemGroup,
}: ManageSubstituteGroupsModalProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const selectedGroup = groups.find(group => group.id === selectedGroupId);
  const selectedGroupMissing = selectedGroupId !== null && selectedGroup === undefined;
  const disabled = busy || upgradeRequired || selectedGroupMissing;
  const query = itemQuery.trim().toLowerCase();

  useEffect(() => {
    if (!visible || selectedGroupMissing) {
      setSelectedGroupId(null);
      setName('');
      setItemQuery('');
    }
  }, [visible, selectedGroupMissing]);

  const selectGroup = (group?: SubstituteGroup) => {
    setSelectedGroupId(group?.id ?? null);
    setName(group?.name ?? '');
    setItemQuery('');
  };

  const save = async (action: () => Promise<void>) => {
    if (disabled) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      Alert.alert('Could Not Save Group', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const saveName = () => void save(async () => {
    if (selectedGroup) {
      await onRenameGroup(selectedGroup.id, name.trim());
    } else {
      selectGroup(await onCreateGroup(name.trim()));
    }
  });

  const deleteGroup = (group: SubstituteGroup) => {
    Alert.alert(
      'Delete Substitute Group?',
      `Delete “${group.name}” and return its items to independent restocking?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Group',
          style: 'destructive',
          onPress: () => void save(async () => {
            await onDeleteGroup(group.id);
            selectGroup();
          }),
        },
      ]
    );
  };

  const filteredItems = selectedGroup ? items.filter(item =>
    item.name.toLowerCase().includes(query) || item.category.toLowerCase().includes(query)
  ) : [];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => !busy && onClose()}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Substitute Groups</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Close substitute groups"
              style={styles.closeButton}
              disabled={busy}
              onPress={onClose}
            >
              <Ionicons name="close" size={23} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {upgradeRequired && (
              <Text style={styles.muted}>Update the Google Sheets connection script to manage substitute groups.</Text>
            )}
            <View accessibilityRole="radiogroup" accessibilityLabel="Substitute groups" style={styles.groupChoices}>
              <TouchableOpacity
                accessibilityRole="radio"
                accessibilityState={{ checked: !selectedGroup, disabled: busy }}
                disabled={busy}
                onPress={() => selectGroup()}
                style={[styles.choice, !selectedGroup && styles.choiceSelected]}
              >
                <Text style={[styles.choiceText, !selectedGroup && styles.choiceTextSelected]}>New Group</Text>
              </TouchableOpacity>
              {groups.map(group => {
                const checked = selectedGroup?.id === group.id;
                return (
                  <TouchableOpacity
                    key={group.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked, disabled: busy }}
                    disabled={busy}
                    onPress={() => selectGroup(group)}
                    style={[styles.choice, checked && styles.choiceSelected]}
                  >
                    <Text style={[styles.choiceText, checked && styles.choiceTextSelected]}>{group.name}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.label}>Group Name</Text>
            <TextInput
              accessibilityLabel="Substitute group name"
              value={name}
              onChangeText={setName}
              editable={!disabled}
              maxLength={80}
              placeholder="e.g. Cooking Oil"
              placeholderTextColor={Colors.textMuted}
              style={styles.input}
            />
            <View style={styles.groupChoices}>
              <TouchableOpacity
                accessibilityRole="button"
                disabled={disabled || !name.trim() || name.trim() === selectedGroup?.name}
                style={[
                  styles.choice, styles.choiceSelected,
                  (disabled || !name.trim() || name.trim() === selectedGroup?.name) && styles.disabled,
                ]}
                onPress={saveName}
              >
                <Text style={styles.choiceTextSelected}>{selectedGroup ? 'Rename Group' : 'Create Group'}</Text>
              </TouchableOpacity>
              {selectedGroup && (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={disabled}
                  style={[styles.choice, styles.deleteChoice, disabled && styles.disabled]}
                  onPress={() => deleteGroup(selectedGroup)}
                >
                  <Text style={styles.deleteText}>Delete Group</Text>
                </TouchableOpacity>
              )}
            </View>
            {selectedGroup && (
              <>
                <Text style={styles.label}>Group Items</Text>
                <TextInput
                  accessibilityLabel="Find stock items"
                  value={itemQuery}
                  onChangeText={setItemQuery}
                  placeholder="Find item by name or category"
                  placeholderTextColor={Colors.textMuted}
                  style={styles.input}
                />
                {filteredItems.length === 0 && <Text style={styles.muted}>No items found.</Text>}
                {filteredItems.map(item => {
                  const checked = item.substituteGroupId === selectedGroup.id;
                  const otherGroup = checked ? undefined : groups.find(group => group.id === item.substituteGroupId);
                  return (
                    <TouchableOpacity
                      key={item.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked, disabled }}
                      accessibilityLabel={`${item.name} in ${item.category}`}
                      accessibilityHint={otherGroup ? `Moves item from ${otherGroup.name}` : undefined}
                      disabled={disabled}
                      onPress={() => void save(() => onSetItemGroup(item, checked ? null : selectedGroup.id))}
                      style={styles.itemRow}
                    >
                      <Ionicons name={checked ? 'checkbox-outline' : 'square-outline'} size={22} color={Colors.primary} />
                      <View style={styles.itemDetails}>
                        <Text style={styles.label}>{item.name}</Text>
                        <Text style={styles.muted}>{item.category}{otherGroup ? ` · In ${otherGroup.name}` : ''}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(26, 41, 32, 0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    padding: Spacing.xl,
    maxHeight: '90%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.sm },
  title: { color: Colors.textPrimary, fontSize: Typography.fontSizes.xl, fontWeight: Typography.fontWeights.bold },
  closeButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
  content: { gap: Spacing.sm, paddingBottom: Spacing.sm },
  groupChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  choice: {
    minHeight: 44,
    maxWidth: '100%',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    borderColor: Colors.border,
    backgroundColor: Colors.surfaceSubtle,
  },
  choiceSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  choiceText: { color: Colors.textPrimary, fontWeight: Typography.fontWeights.semibold },
  choiceTextSelected: { color: Colors.textLight, fontWeight: Typography.fontWeights.semibold },
  deleteChoice: { backgroundColor: Colors.dangerBg, borderColor: Colors.dangerBorder },
  deleteText: { color: Colors.dangerText, fontWeight: Typography.fontWeights.semibold },
  disabled: { opacity: 0.6 },
  input: {
    color: Colors.textPrimary,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    minHeight: 44,
  },
  label: { color: Colors.textPrimary, fontWeight: Typography.fontWeights.semibold },
  muted: { color: Colors.textSecondary, fontSize: Typography.fontSizes.sm },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingVertical: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  itemDetails: { flex: 1 },
});
