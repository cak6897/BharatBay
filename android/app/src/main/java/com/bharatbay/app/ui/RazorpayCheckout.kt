package com.bharatbay.app.ui

import android.app.Activity
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.PurchaseResp
import com.razorpay.Checkout
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import org.json.JSONObject

sealed class RazorpayEvent {
    data class Success(val razorpayPaymentId: String) : RazorpayEvent()
    data class Failure(val code: Int, val message: String) : RazorpayEvent()
}

/** MainActivity writes checkout outcomes here (PaymentResultListener). */
object RazorpayResult {
    val events = MutableStateFlow<RazorpayEvent?>(null)
}

/** Opens the native Razorpay Checkout sheet for a server-created order. */
fun launchRazorpayCheckout(
    activity: Activity,
    orderId: String,
    keyId: String,
    amountPaise: Long,
    description: String,
) {
    val checkout = Checkout()
    val params = JSONObject().apply {
        put("key", keyId)
        put("amount", amountPaise)
        put("currency", "INR")
        put("name", "BharatBay")
        put("description", description)
        put("order_id", orderId) // server-created order — amount is enforced server-side
        put("theme", JSONObject().put("color", "#0A3D62"))
    }
    checkout.open(activity, params)
}

/**
 * Shared buy flow for packs:
 *  1. POST /packs/purchase → Razorpay order (or instant grant in dev mode)
 *  2. Open native Checkout sheet
 *  3. On success → POST /packs/payments/verify (server fetches the payment
 *     entity from Razorpay, validates order + amount + captured status)
 *  4. Refresh wallet; webhook remains the redundant grant path.
 */
class PackBuyer(
    private val scope: CoroutineScope,
    private val activity: Activity?,
    private val onRefresh: suspend () -> Unit,
    private val onError: (String) -> Unit,
    private val onBusy: (Boolean) -> Unit = {},
) {
    private var pending: PurchaseResp? = null

    fun buy(kind: String, description: String) {
        onBusy(true)
        scope.launch {
            try {
                val r = ApiClient.api.purchasePack(mapOf("kind" to kind))
                if (r.dev) {
                    ApiClient.api.devConfirm(mapOf("purchase_id" to r.purchaseId))
                    onRefresh()
                } else if (activity != null && r.razorpayOrderId != null && r.keyId != null) {
                    pending = r
                    launchRazorpayCheckout(
                        activity, r.razorpayOrderId, r.keyId,
                        r.amountPaise ?: 29900L, description)
                } else {
                    onError("Payments not configured on server")
                }
            } catch (e: Exception) {
                onError("Purchase failed — try again")
            } finally {
                onBusy(false)
            }
        }
    }

    fun handle(event: RazorpayEvent) {
        RazorpayResult.events.value = null // consume
        val p = pending ?: return
        when (event) {
            is RazorpayEvent.Success -> {
                onBusy(true)
                scope.launch {
                    try {
                        ApiClient.api.verifyPayment(mapOf(
                            "purchase_id" to p.purchaseId.toString(),
                            "razorpay_payment_id" to event.razorpayPaymentId))
                        pending = null
                        onRefresh()
                    } catch (e: Exception) {
                        onError("Payment received — verification pending; wallet updates via webhook")
                    } finally {
                        onBusy(false)
                    }
                }
            }
            is RazorpayEvent.Failure -> {
                pending = null
                onError("Payment cancelled or failed")
            }
        }
    }
}
