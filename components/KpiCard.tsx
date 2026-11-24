import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';

interface KpiCardProps {
  title: string;
  value: number;
  subtitle: string;
  type?: 'total' | 'optimal' | 'belowMin' | 'aboveMax';
}

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  subtitle,
  type = 'total',
}) => {
  let valueColor = Colors.primary;
  let accentBorder = Colors.border;
  let bg = Colors.surface;

  switch (type) {
    case 'optimal':
      valueColor = Colors.optimalText;
      accentBorder = Colors.optimalBorder;
      break;
    case 'belowMin':
      valueColor = Colors.dangerText;
      accentBorder = Colors.dangerBorder;
      break;
    case 'aboveMax':
      valueColor = Colors.warningText;
      accentBorder = Colors.warningBorder;
      break;
    case 'total':
    default:
      valueColor = Colors.primary;
      accentBorder = Colors.primary;
      break;
  }

  return (
    <View style={[styles.card, { borderTopColor: accentBorder }]}>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Text style={[styles.value, { color: valueColor }]}>{value}</Text>
      <Text style={styles.subtitle} numberOfLines={1}>
        {subtitle}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
    borderTopWidth: 4,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
    flex: 1,
    minWidth: 140,
    margin: 4,
  },
  title: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
    fontWeight: Typography.fontWeights.medium,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  value: {
    fontSize: Typography.fontSizes.xxxl,
    fontWeight: Typography.fontWeights.bold,
    marginVertical: 4,
  },
  subtitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textMuted,
  },
});
