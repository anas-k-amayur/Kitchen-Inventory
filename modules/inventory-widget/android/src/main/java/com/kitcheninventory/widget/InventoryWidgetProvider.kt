package com.kitcheninventory.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject

class InventoryWidgetProvider : AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != SELECT_CARD_ACTION) {
      super.onReceive(context, intent)
      return
    }

    val widgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    val manager = AppWidgetManager.getInstance(context)
    if (manager.getAppWidgetInfo(widgetId)?.provider != component(context)) return

    val card = Card.entries.firstOrNull { it.key == intent.getStringExtra(CARD_EXTRA) } ?: return
    preferences(context).edit().putString(cardPreference(widgetId), card.key).apply()
    updateWidget(context, manager, widgetId, readSnapshot(context))
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, appWidgetIds: IntArray) {
    val snapshot = readSnapshot(context)
    for (widgetId in appWidgetIds) updateWidget(context, manager, widgetId, snapshot)
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle
  ) {
    updateWidget(context, manager, appWidgetId, readSnapshot(context), newOptions)
  }

  override fun onDeleted(context: Context, appWidgetIds: IntArray) {
    val editor = preferences(context).edit()
    for (widgetId in appWidgetIds) editor.remove(cardPreference(widgetId))
    editor.apply()
  }

  private enum class Card(val key: String, val buttonId: Int, val labelId: Int) {
    DASHBOARD("dashboard", R.id.inventory_widget_dashboard, R.string.inventory_widget_dashboard_label),
    INVENTORY("inventory", R.id.inventory_widget_inventory, R.string.inventory_widget_inventory_label),
    RESTOCK("restock", R.id.inventory_widget_restock, R.string.inventory_widget_restock_label)
  }

  companion object {
    private const val SELECT_CARD_ACTION = "com.kitcheninventory.widget.SELECT_CARD"
    private const val CARD_EXTRA = "card"
    private const val SNAPSHOT_KEY = "snapshot"
    private const val PREFERENCES = "kitchen_inventory_widget"
    private const val MAX_TEXT_LENGTH = 160
    private val rowIds = intArrayOf(
      R.id.inventory_widget_row_1,
      R.id.inventory_widget_row_2,
      R.id.inventory_widget_row_3,
      R.id.inventory_widget_row_4
    )

    internal fun setSnapshot(context: Context, payload: String) {
      val updated = payload.takeIf { it.isNotEmpty() }?.let(::normalizeSnapshot)
      val prefs = preferences(context)
      if (updated?.toString() == prefs.getString(SNAPSHOT_KEY, null)) return

      val editor = prefs.edit()
      if (updated == null) editor.remove(SNAPSHOT_KEY) else editor.putString(SNAPSHOT_KEY, updated.toString())
      editor.apply()

      val manager = AppWidgetManager.getInstance(context)
      for (widgetId in manager.getAppWidgetIds(component(context))) {
        updateWidget(context, manager, widgetId, updated)
      }
    }

    private fun normalizeSnapshot(payload: String): JSONObject {
      val incoming = JSONObject(payload)
      val normalized = JSONObject()
      for (card in Card.entries) {
        val data = incoming.getJSONObject(card.key)
        val rows = data.getJSONArray("rows")
        val visibleRows = JSONArray()
        for (index in 0 until minOf(rows.length(), rowIds.size)) {
          visibleRows.put(rows.getString(index).trim().take(MAX_TEXT_LENGTH))
        }
        normalized.put(card.key, JSONObject()
          .put("summary", data.getString("summary").trim().take(MAX_TEXT_LENGTH))
          .put("rows", visibleRows)
          .put("totalRows", maxOf(data.getInt("totalRows"), rows.length())))
      }
      return normalized
    }

    private fun updateWidget(
      context: Context,
      manager: AppWidgetManager,
      widgetId: Int,
      snapshot: JSONObject?,
      options: Bundle = manager.getAppWidgetOptions(widgetId)
    ) {
      val views = RemoteViews(context.packageName, R.layout.inventory_widget)
      val selectedKey = preferences(context).getString(cardPreference(widgetId), null)
      val selected = Card.entries.firstOrNull { it.key == selectedKey } ?: Card.DASHBOARD
      for (card in Card.entries) {
        val active = card == selected
        val background = if (active) R.drawable.inventory_widget_active_tab else R.drawable.inventory_widget_tab
        val textColor = if (active) R.color.inventory_widget_active_tab_text else R.color.inventory_widget_tab_text
        val description = if (active) R.string.inventory_widget_selected_card else R.string.inventory_widget_show_card
        views.setInt(card.buttonId, "setBackgroundResource", background)
        views.setTextColor(card.buttonId, context.getColor(textColor))
        views.setContentDescription(card.buttonId, context.getString(description, context.getString(card.labelId)))
        views.setOnClickPendingIntent(card.buttonId, cardIntent(context, widgetId, card))
      }

      val data = snapshot?.optJSONObject(selected.key)
      val summary = data?.optString("summary").orEmpty()
      views.setTextViewText(R.id.inventory_widget_summary, summary.ifBlank {
        context.getString(R.string.inventory_widget_empty)
      })
      val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 120)
      val capacity = ((height - 80) / 18).coerceIn(0, rowIds.size)
      val lines = cardLines(context, data, capacity)
      rowIds.forEachIndexed { index, id ->
        val text = lines.getOrNull(index)
        views.setTextViewText(id, text.orEmpty())
        views.setViewVisibility(id, if (text.isNullOrBlank()) View.GONE else View.VISIBLE)
      }
      manager.updateAppWidget(widgetId, views)
    }

    private fun cardLines(context: Context, data: JSONObject?, capacity: Int): List<String> {
      val rows = data?.optJSONArray("rows") ?: return emptyList()
      val lines = (0 until minOf(rows.length(), capacity)).map { rows.optString(it) }.toMutableList()
      val totalRows = data.optInt("totalRows", rows.length())
      if (totalRows > lines.size && capacity > 1) {
        if (lines.size == capacity) lines.removeAt(lines.lastIndex)
        lines.add(context.getString(R.string.inventory_widget_more, totalRows - lines.size))
      }
      return lines
    }

    private fun cardIntent(context: Context, widgetId: Int, card: Card): PendingIntent {
      val intent = Intent(context, InventoryWidgetProvider::class.java)
        .setAction(SELECT_CARD_ACTION)
        .setData(Uri.Builder().scheme("inventory-widget").authority(context.packageName)
          .appendPath(widgetId.toString()).appendPath(card.key).build())
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
        .putExtra(CARD_EXTRA, card.key)
      return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun preferences(context: Context) = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    private fun component(context: Context) = ComponentName(context, InventoryWidgetProvider::class.java)

    private fun cardPreference(widgetId: Int) = "card.$widgetId"

    private fun readSnapshot(context: Context): JSONObject? =
      preferences(context).getString(SNAPSHOT_KEY, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
  }
}
