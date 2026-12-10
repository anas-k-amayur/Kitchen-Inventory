package com.kitcheninventory.widget

import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class InventoryWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("InventoryWidget")

    AsyncFunction("setSnapshot") { payload: String ->
      val context = checkNotNull(appContext.reactContext) {
        "The Kitchen Inventory Android context is unavailable."
      }.applicationContext
      InventoryWidgetProvider.setSnapshot(context, payload)
    }.runOnQueue(Queues.MAIN)
  }
}
