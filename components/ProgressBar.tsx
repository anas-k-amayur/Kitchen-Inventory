import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, BorderRadius, Typography } from '../constants/theme';
import { formatStockValue } from '../utils/smartStepper';

interface ProgressBarProps {
  current: number;
  min: number;
  max: number;
  unit: string;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({ current, min, max, unit }) => {
  // Cap calculation scale at 120% of max to accommodate overstocked items cleanly
  const scaleMax = Math.max(max * 1.2, current * 1.05, 1);
  const currentPercent = Math.min(Math.max((current / scaleMax) * 100, 0), 100);
  const minPercent = Math.min(Math.max((min / scaleMax) * 100, 0), 100);
  const maxPercent = Math.min(Math.max((max / scaleMax) * 100, 0), 100);

  let barColor = Colors.optimalText;
  if (current < min) {
    barColor = Colors.dangerText;
  } else if (current > max) {
    barColor = Colors.warningText;
  }

  return (
    <View style={styles.container}>
      <View style={styles.track}>
        {/* Fill bar */}
        <View
          style={[
            styles.fill,
            {
              width: `${currentPercent}%`,
              backgroundColor: barColor,
            },
          ]}
        />
        {/* Min Limit Marker */}
        <View
          style={[
            styles.marker,
            { left: `${minPercent}%`, backgroundColor: Colors.dangerText },
          ]}
        />
        {/* Max Limit Marker */}
        <View
          style={[
            styles.marker,
            { left: `${maxPercent}%`, backgroundColor: Colors.textSecondary },
          ]}
        />
      </View>

      {/* Numerical Indicators */}
      <View style={styles.labelsRow}>
        <Text style={styles.labelMin}>
          Min: <Text style={styles.bold}>{formatStockValue(min)}</Text> {unit}
        </Text>
        <Text style={styles.labelMax}>
          Max: <Text style={styles.bold}>{formatStockValue(max)}</Text> {unit}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: 6,
    width: '100%',
  },
  track: {
    height: 8,
    backgroundColor: Colors.borderLight,
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
  },
  fill: {
    height: '100%',
    borderRadius: BorderRadius.full,
  },
  marker: {
    position: 'absolute',
    width: 2,
    height: '100%',
    zIndex: 2,
    opacity: 0.8,
  },
  labelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  labelMin: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
  },
  labelMax: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.textSecondary,
  },
  bold: {
    fontWeight: Typography.fontWeights.semibold,
    color: Colors.textPrimary,
  },
});
