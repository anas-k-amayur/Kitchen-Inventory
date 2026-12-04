import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { Ionicons } from '@expo/vector-icons';

interface AddCategoryModalProps {
  visible: boolean;
  onClose: () => void;
  onAddCategory: (categoryName: string) => Promise<void>;
}

export const AddCategoryModal: React.FC<AddCategoryModalProps> = ({
  visible,
  onClose,
  onAddCategory,
}) => {
  const [categoryName, setCategoryName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async () => {
    const trimmed = categoryName.trim();
    if (!trimmed) {
      Alert.alert('Validation Error', 'Please enter a category name (e.g. Beverages, Bakery, Frozen).');
      return;
    }

    setIsSubmitting(true);
    try {
      await onAddCategory(trimmed);
      setCategoryName('');
      onClose();
    } catch (err: any) {
      Alert.alert('Error Adding Category', err?.message || 'Failed to duplicate template tab in Google Sheets.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.dialog}>
          <View style={styles.iconCircle}>
            <Ionicons name="folder-outline" size={28} color={Colors.primary} />
          </View>

          <Text style={styles.title}>Add New Category</Text>
          <Text style={styles.description}>
            This will duplicate the <Text style={styles.bold}>Category Template</Text> tab in your Google Sheet, name it, and link it into the next empty expansion row in Dashboard!A10:A19.
          </Text>

          <View style={styles.inputContainer}>
            <Text style={styles.label}>Category Name</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. Beverages, Bakery, Snacks"
              value={categoryName}
              onChangeText={setCategoryName}
              placeholderTextColor={Colors.textMuted}
              autoFocus
            />
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              style={styles.cancelBtn}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Ionicons name="close" size={16} color={Colors.textSecondary} />
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={isSubmitting ? 'Creating Tab' : 'Create Category'}
              accessibilityState={{ busy: isSubmitting, disabled: isSubmitting }}
              style={[styles.confirmBtn, isSubmitting && styles.btnDisabled]}
              onPress={handleSubmit}
              disabled={isSubmitting}
            >
              {!isSubmitting && <Ionicons name="add" size={16} color={Colors.textLight} />}
              <Text style={styles.confirmBtnText}>
                {isSubmitting ? 'Creating Tab...' : 'Create Category'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(26, 41, 32, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  dialog: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.xl,
    padding: Spacing.xl,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 6,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primaryTint,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    fontSize: Typography.fontSizes.lg,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  description: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.xs,
    marginBottom: Spacing.lg,
    lineHeight: 18,
  },
  bold: {
    fontWeight: Typography.fontWeights.bold,
    color: Colors.primaryDark,
  },
  inputContainer: {
    width: '100%',
    marginBottom: Spacing.xl,
  },
  label: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.textPrimary,
    marginBottom: 6,
  },
  input: {
    width: '100%',
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    fontSize: Typography.fontSizes.md,
    color: Colors.textPrimary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  cancelBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.semibold,
    fontSize: Typography.fontSizes.sm,
  },
  confirmBtn: {
    flex: 1.5,
    minHeight: 44,
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  confirmBtnText: {
    flexShrink: 1,
    textAlign: 'center',
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.sm,
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
