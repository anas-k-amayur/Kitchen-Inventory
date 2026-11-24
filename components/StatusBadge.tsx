import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, BorderRadius, Typography } from '../constants/theme';
import { StockStatus, CategoryHealth } from '../types';

interface StatusBadgeProps {
  status: StockStatus | CategoryHealth;
  size?: 'small' | 'medium';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, size = 'small' }) => {
  let bg = Colors.optimalBg;
  let text = Colors.optimalText;
  let border = Colors.optimalBorder;
  let label = status;

  if (status === 'Below Min' || status === 'Restock Needed' || status.includes('Restock') || status.includes('low')) {
    bg = Colors.dangerBg;
    text = Colors.dangerText;
    border = Colors.dangerBorder;
    label = status === 'Below Min' ? 'Low Stock' : status;
  } else if (status === 'Above Max' || status === 'Overstocked') {
    bg = Colors.warningBg;
    text = Colors.warningText;
    border = Colors.warningBorder;
    label = status === 'Above Max' ? 'Overstocked' : status;
  } else if (status === 'OK' || status === 'All Optimal') {
    bg = Colors.optimalBg;
    text = Colors.optimalText;
    border = Colors.optimalBorder;
    label = status === 'OK' ? 'Optimal' : status;
  } else {
    bg = Colors.surfaceSubtle;
    text = Colors.textMuted;
    border = Colors.border;
  }

  const isSmall = size === 'small';

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: bg, borderColor: border },
        isSmall ? styles.badgeSmall : styles.badgeMedium,
      ]}
    >
      <Text
        style={[
          styles.text,
          { color: text },
          isSmall ? styles.textSmall : styles.textMedium,
        ]}
      >
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeSmall: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeMedium: {
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  text: {
    fontWeight: Typography.fontWeights.semibold,
  },
  textSmall: {
    fontSize: Typography.fontSizes.xs,
  },
  textMedium: {
    fontSize: Typography.fontSizes.sm,
  },
});
