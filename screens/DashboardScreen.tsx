import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { Colors, BorderRadius, Typography, Spacing } from '../constants/theme';
import { CategorySummary, DashboardKPIs } from '../types';
import { KpiCard } from '../components/KpiCard';
import { CategoryHealthCard } from '../components/CategoryHealthCard';
import { Ionicons } from '@expo/vector-icons';

interface DashboardScreenProps {
  kpis: DashboardKPIs;
  categories: CategorySummary[];
  isRefreshing: boolean;
  onRefresh: () => void;
  onSelectCategory: (categoryName: string) => void;
  onNavigateToShoppingList: () => void;
  onOpenAddItem: () => void;
  onOpenAddCategory: () => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  kpis,
  categories,
  isRefreshing,
  onRefresh,
  onSelectCategory,
  onNavigateToShoppingList,
  onOpenAddItem,
  onOpenAddCategory,
}) => {
  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={Colors.primary}
            colors={[Colors.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* KPI Summary Cards Grid (synced from Dashboard!B20:E20) */}
        <View style={styles.kpiSection}>
          <Text style={styles.sectionHeader}>INVENTORY OVERVIEW</Text>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiRow}>
              <KpiCard
                title="Total Tracked"
                value={kpis.totalItems}
                subtitle={`${categories.length} Categories`}
                type="total"
              />
              <KpiCard
                title="Optimal Stock"
                value={kpis.optimal}
                subtitle={
                  kpis.totalItems > 0
                    ? `${Math.round((kpis.optimal / kpis.totalItems) * 100)}% of items`
                    : 'All OK'
                }
                type="optimal"
              />
            </View>
            <View style={styles.kpiRow}>
              <KpiCard
                title="Below Min"
                value={kpis.belowMin}
                subtitle="Restock needed"
                type="belowMin"
              />
              <KpiCard
                title="Above Max"
                value={kpis.aboveMax}
                subtitle="Over capacity"
                type="aboveMax"
              />
            </View>
          </View>
        </View>

        {/* Low Stock Urgent Alert Banner */}
        {kpis.belowMin > 0 && (
          <TouchableOpacity
            style={styles.alertBanner}
            onPress={onNavigateToShoppingList}
            activeOpacity={0.8}
          >
            <View style={styles.alertIcon}>
              <Ionicons name="cart" size={22} color={Colors.dangerText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.alertTitle}>
                {kpis.belowMin} {kpis.belowMin === 1 ? 'item is' : 'items are'} below minimum limit!
              </Text>
              <Text style={styles.alertSubtitle}>
                Tap to open shopping restock checklist
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={18} color={Colors.dangerText} />
          </TouchableOpacity>
        )}

        {/* Category Health List (Dashboard!A10:H19) */}
        <View style={styles.categorySection}>
          <View style={styles.sectionTitleRow}>
            <Text style={styles.sectionHeader}>CATEGORY HEALTH SUMMARY</Text>
            <TouchableOpacity onPress={onOpenAddCategory} style={styles.addCategoryHeaderBtn}>
              <Ionicons name="add-circle-outline" size={16} color={Colors.primary} />
              <Text style={styles.addCategoryHeaderText}>Add Category</Text>
            </TouchableOpacity>
          </View>

          {categories.map((cat, idx) => (
            <CategoryHealthCard
              key={`${cat.category}_${idx}`}
              category={cat}
              onPress={() => onSelectCategory(cat.category)}
            />
          ))}

          {categories.length === 0 && (
            <View style={styles.emptyCategories}>
              <Text style={styles.emptyText}>No categories found in connected sheet.</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Floating Action Button (FAB) */}
      <View style={styles.fabContainer}>
        <TouchableOpacity
          style={styles.fabCategory}
          onPress={onOpenAddCategory}
          activeOpacity={0.8}
        >
          <Ionicons name="folder-outline" size={18} color={Colors.primaryDark} />
          <Text style={styles.fabCategoryText}>+ Category</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.fabItem}
          onPress={onOpenAddItem}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={24} color={Colors.textLight} />
          <Text style={styles.fabItemText}>Add Item</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: 90, // room for FAB
  },
  kpiSection: {
    marginBottom: Spacing.lg,
  },
  sectionHeader: {
    fontSize: Typography.fontSizes.xs,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: Spacing.sm,
  },
  kpiGrid: {
    gap: 8,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  alertBanner: {
    backgroundColor: Colors.dangerBg,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    padding: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: Spacing.lg,
  },
  alertIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  alertTitle: {
    fontSize: Typography.fontSizes.sm,
    fontWeight: Typography.fontWeights.bold,
    color: Colors.dangerText,
  },
  alertSubtitle: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.dangerText,
    marginTop: 2,
  },
  categorySection: {
    marginBottom: Spacing.lg,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  addCategoryHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addCategoryHeaderText: {
    fontSize: Typography.fontSizes.xs,
    color: Colors.primary,
    fontWeight: Typography.fontWeights.semibold,
  },
  emptyCategories: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.xl,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: Typography.fontSizes.sm,
    color: Colors.textMuted,
  },
  fabContainer: {
    position: 'absolute',
    bottom: 20,
    right: 20,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  fabCategory: {
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 14,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 4,
    elevation: 3,
  },
  fabCategoryText: {
    color: Colors.primaryDark,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.sm,
  },
  fabItem: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 16,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: Colors.shadowColor,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 5,
  },
  fabItemText: {
    color: Colors.textLight,
    fontWeight: Typography.fontWeights.bold,
    fontSize: Typography.fontSizes.sm,
  },
});
