package com.bharatbay.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale

// Brand
val BbNavy = Color(0xFF0A3D62)
val BbNavyDark = Color(0xFF072A45)
val BbSaffron = Color(0xFFFF8F00)
val BbCream = Color(0xFFFFF8E1)
val BbGreen = Color(0xFF1B5E20)

fun formatPaise(paise: Long): String {
    val rupees = paise / 100.0
    return "₹" + String.format(Locale.ENGLISH, "%,.0f", rupees)
}

fun validatePincode(pincode: String): String? = when {
    pincode.matches(Regex("5[6-9]\\d{4}")) -> "Karnataka"
    pincode.matches(Regex("403\\d{3}")) -> "Goa"
    else -> null
}

@Composable
fun KycBadge(status: String, onVerify: () -> Unit) {
    when (status) {
        "VERIFIED" -> Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFE8F5E9))) {
            Text(
                "Identity verified by provider",
                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                color = BbGreen, fontWeight = FontWeight.SemiBold,
            )
        }
        else -> Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFFFF3E0))) {
            Column(Modifier.padding(12.dp)) {
                Text("⚠️ Aadhaar KYC not completed", fontWeight = FontWeight.SemiBold)
                Text(
                    when (status) {
                        "IN_PROGRESS" -> "Verification in progress."
                        "UNAVAILABLE" -> "No approved KYC provider is configured; verification cannot be claimed."
                        "FAILED" -> "Verification was not completed."
                        else -> "Required to publish listings, unmask contacts, and make offers."
                    },
                    fontSize = 12.sp,
                )
                if (status != "IN_PROGRESS") {
                    Button(onClick = onVerify, colors = ButtonDefaults.buttonColors(containerColor = BbSaffron)) {
                        Text("Identity verification")
                    }
                }
            }
        }
    }
}

@Composable
fun ErrorText(msg: String?) {
    if (!msg.isNullOrBlank()) {
        Text(msg, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
    }
}
