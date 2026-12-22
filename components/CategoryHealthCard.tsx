import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { CategorySummary } from '../types';
import { StatusBadge } from './StatusBadge';
import { Ionicons } from '@expo/vector-icons';

interface CategoryHealthCardProps {
  category: CategorySummary;
  onPress: () => void;
}

export const CategoryHealthCard: React.FC<CategoryHealthCardProps> = ({
  category,
  onPress,
}) => {
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={styles.topRow}>
        <View style={styles.titleContainer}>
          <Text style={styles.categoryName}>{category.category}</Text>
          <Text style={styles.itemCount}>
            {category.totalItems} {category.totalItems === 1 ? 'item' : 'items'}
          </Text>
        </View>
        <StatusBadge status={category.categoryHealth === 'Restock Needed' ? 'Below Min' : category.categoryHealth} size="small" />
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statPill}>
          <Text style={[styles.statValue, { color: Colors.optimalText }]}>
            {category.okCount}
          </Text>
          <Text style={styles.statLabel}>Optimal</Text>
        </View>

        {category.belowMinCount > 0 && (
          <View style={[styles.statPill, { backgroundColor: Colors.dangerBg }]}>
            <Text style={[styles.statValue, { color: Colors.dangerText }]}>
              {category.belowMinCount}
            </Text>
            <Text style={[styles.statLabel, { color: Colors.dangerText }]}>
              Below Min
            </Text>
          </View>
        )}

        {category.aboveMaxCount > 0 && (
          <View style={[styles.statPill, { backgroundColor: Colors.warningBg }]}>
            <Text style={[styles.statValue, { color: Colors.warningText }]}>
              {category.aboveMaxCount}
            </Text>
            <Text style={[styles.statLabel, { color: Colors.warningText }]}>
              Over Max
            </Text>
          </View>
        )}

        <View style={styles.chevron}>
          <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  titleContainer: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  categoryName: {
    fontSize: Typography.fontSizes.md,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textPrimary,
  },
  itemCount: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    paddingTop: Spacing.sm,
  },
  statPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: BorderRadius.sm,
    gap: 4,
  },
  statValue: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
  },
  statLabel: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
  },
  chevron: {
    marginLeft: 'auto',
  },
});
