package com.bharatbay.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.SessionStore
import kotlinx.coroutines.launch

@Composable
fun LoginScreen(onLoggedIn: () -> Unit) {
    val ctx = LocalContext.current
    var phone by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var otpSent by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BbCream)
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("Login", fontSize = 24.sp, color = BbNavy)
        Spacer(Modifier.height(20.dp))
        OutlinedTextField(
            value = phone,
            onValueChange = { phone = it.filter(Char::isDigit).take(10) },
            label = { Text("Mobile number (10 digits)") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            singleLine = true, modifier = Modifier.fillMaxWidth(),
        )
        if (otpSent) {
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = code,
                onValueChange = { code = it.filter(Char::isDigit).take(6) },
                label = { Text("OTP (6 digits)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                singleLine = true, modifier = Modifier.fillMaxWidth(),
            )
        }
        Spacer(Modifier.height(16.dp))
        ErrorText(error)
        Button(
            onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        if (!otpSent) {
                            val resp = ApiClient.api.otpRequest(mapOf("phone" to phone))
                            otpSent = true
                            resp.dev_otp?.let { code = it } // dev convenience
                        } else {
                            val resp = ApiClient.api.otpVerify(mapOf("phone" to phone, "code" to code))
                            SessionStore.save(ctx, resp.token, null)
                            onLoggedIn()
                        }
                    } catch (e: Exception) {
                        error = when {
                            otpSent -> "Invalid or expired OTP"
                            e.message?.contains("503") == true -> "Phone OTP delivery is not configured on this server."
                            else -> "Could not send OTP — check server"
                        }
                    } finally { busy = false }
                }
            },
            enabled = !busy && phone.length == 10 && (!otpSent || code.length == 6),
            colors = ButtonDefaults.buttonColors(containerColor = BbNavy),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (otpSent) "Verify OTP" else "Send OTP") }
    }
}

@Composable
fun KycScreen(onDone: (String) -> Unit) {
    var busy by remember { mutableStateOf(false) }
    var consent by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BbCream)
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("Aadhaar identity verification", fontSize = 20.sp, color = BbNavy)
        Spacer(Modifier.height(12.dp))
        Text(
            "BharatBay does not collect or store Aadhaar numbers, scans, biometrics, or OTPs. " +
                "A real, approved Aadhaar KYC provider must be configured before verification can begin.",
            fontSize = 13.sp,
        )
        Spacer(Modifier.height(16.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = consent, onCheckedChange = { consent = it })
            Text(
                "I consent to sharing identity verification data with an approved Aadhaar KYC provider.",
                fontSize = 13.sp,
            )
        }
        Text(
            "Your consent record is stored. Identity verification remains unavailable until a provider is integrated.",
            fontSize = 12.sp,
        )
        Spacer(Modifier.height(16.dp))
        ErrorText(error)
        Button(
            onClick = {
                busy = true; error = null
                scope.launch {
                    try {
                        val init = ApiClient.api.kycInit(mapOf("consent" to true))
                        if (init.mock) {
                            // DEV_MODE only: complete the mock verification inline
                            ApiClient.api.kycMockVerify(mapOf("session" to init.session))
                            onDone("VERIFIED")
                        } else {
                            error = init.message ?: "Verification status: ${init.kyc_status}"
                            onDone(init.kyc_status)
                        }
                    } catch (e: Exception) {
                        val status = runCatching { ApiClient.api.kycStatus().kyc_status }.getOrDefault("UNAVAILABLE")
                        error = if (status == "UNAVAILABLE") {
                            "No approved KYC provider is configured. Your Aadhaar details were not collected."
                        } else {
                            "Could not start verification. Status: $status"
                        }
                        onDone(status)
                    } finally { busy = false }
                }
            },
            enabled = !busy && consent,
            colors = ButtonDefaults.buttonColors(containerColor = BbSaffron),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (busy) "Checking provider…" else "Continue with consent") }
    }
}
