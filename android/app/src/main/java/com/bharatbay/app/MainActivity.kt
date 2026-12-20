package com.bharatbay.app

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.SessionStore
import com.bharatbay.app.ui.*
import com.razorpay.Checkout
import com.razorpay.PaymentResultListener
import org.json.JSONObject

class MainActivity : ComponentActivity(), PaymentResultListener {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SessionStore.init(this)
        setContent { BharatBayApp() }
    }

    fun launchPaymentCheckout(orderId: String?, keyId: String?, amountPaise: Long?): Boolean {
        if (orderId.isNullOrBlank() || keyId.isNullOrBlank() || amountPaise == null || amountPaise <= 0) {
            return false
        }
        return try {
            Checkout().apply { setKeyID(keyId) }.open(this, JSONObject().apply {
                put("name", "BharatBay")
                put("description", "Marketplace credits")
                put("order_id", orderId)
                put("amount", amountPaise)
                put("currency", "INR")
                put("theme", JSONObject().put("color", "#0A3D62"))
            })
            true
        } catch (_: Exception) {
            false
        }
    }

    override fun onPaymentSuccess(paymentId: String?) {
        Toast.makeText(this, "Checkout submitted; credits appear after payment confirmation.", Toast.LENGTH_LONG).show()
    }

    override fun onPaymentError(code: Int, description: String?) {
        Toast.makeText(this, "Checkout was not completed.", Toast.LENGTH_LONG).show()
    }
}

@Composable
fun BharatBayApp() {
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var screen by remember { mutableStateOf(if (SessionStore.token.isNullOrBlank()) "welcome" else "role") }
    var role by remember { mutableStateOf(SessionStore.role) }
    var kycStatus by remember { mutableStateOf("UNVERIFIED") }

    LaunchedEffect(screen) {
        if (screen == "role" || screen == "seller" || screen == "buyer") {
            try { kycStatus = ApiClient.api.kycStatus().kyc_status } catch (_: Exception) { }
        }
    }

    when (screen) {
        "welcome" -> WelcomeScreen(onDone = {
            screen = if (SessionStore.token.isNullOrBlank()) "login" else "role"
        })
        "login" -> LoginScreen(onLoggedIn = { screen = "role" })
        "role" -> RoleSelectScreen(
            onPick = { r ->
                role = r
                SessionStore.setRole(ctx, r)
                screen = r
            },
            onLogout = {
                SessionStore.clear(ctx)
                screen = "welcome"
            },
        )
        "seller" -> SellerFlow(kycStatus, onVerifyKyc = { screen = "kyc" })
        "buyer" -> BuyerFlow(kycStatus, onVerifyKyc = { screen = "kyc" })
        "kyc" -> KycScreen(onDone = { status ->
            kycStatus = status
            screen = role ?: "role"
        })
    }
}
