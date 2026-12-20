package com.bharatbay.app.ui

import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.bharatbay.app.data.ApiClient
import com.bharatbay.app.data.CatalogEntry
import com.bharatbay.app.data.CreateListingReq
import com.bharatbay.app.data.SellerDashboard
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch

@Composable
fun SellerFlow(kycStatus: String, onVerifyKyc: () -> Unit) {
    var tab by remember { mutableIntStateOf(0) }
    var dashboard by remember { mutableStateOf<SellerDashboard?>(null) }
    var kyc by remember { mutableStateOf(kycStatus) }
    var refresh by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(refresh) {
        try {
            dashboard = ApiClient.api.sellerDashboard()
            kyc = ApiClient.api.kycStatus().kyc_status
        } catch (_: Exception) { }
    }

    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            Tab(tab == 0, onClick = { tab = 0 }) { Text("Dashboard", Modifier.padding(12.dp)) }
            Tab(tab == 1, onClick = { tab = 1 }) { Text("Create Listing", Modifier.padding(12.dp)) }
        }
        if (kyc != "VERIFIED") {
            KycBadge(kyc, onVerify = onVerifyKyc)
        }
        when (tab) {
            0 -> DashboardTab(dashboard) { refresh++ }
            else -> CreateListingTab(kyc == "VERIFIED") {
                tab = 0; refresh++
            }
        }
    }
}

@Composable
fun DashboardTab(dashboard: SellerDashboard?, onChanged: () -> Unit) {
    val activity = LocalContext.current as? androidx.activity.ComponentActivity
    val scope = rememberCoroutineScope()
    var err by remember { mutableStateOf<String?>(null) }
    var paying by remember { mutableStateOf(false) }
    val buyer = remember {
        PackBuyer(scope, activity,
            onRefresh = { onChanged() },
            onError = { err = it },
            onBusy = { paying = it })
    }
    LaunchedEffect(Unit) {
        RazorpayResult.events.filterNotNull().collect { buyer.handle(it) }
    }
    LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Card {
                Column(Modifier.padding(16.dp)) {
                    Text("Listing credits left: ${dashboard?.listingCredits ?: "-"}",
                        fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Text("Each listing lasts 90 days. Listings not renewed by expiry are deleted.",
                        fontSize = 12.sp)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = {
                            val firstPack = dashboard?.listings.isNullOrEmpty() &&
                                (dashboard?.listingCredits ?: 0) == 0
                            buyer.buy(
                                if (firstPack) "SELLER_PACK" else "SELLER_EXTRA_LISTING",
                                "Seller listing: 90 days (up to 4 images)")
                        }, enabled = !paying, colors = ButtonDefaults.buttonColors(containerColor = BbNavy)) {
                            Text(if (paying) "Processing…"
                                else if (dashboard?.listings.isNullOrEmpty() == true && dashboard?.listingCredits == 0)
                                "Start selling · ₹299" else "+1 Listing · ₹299")
                        }
                        Text("₹299 = 1 listing for 90 days\n(up to 4 images)", fontSize = 11.sp,
                            modifier = Modifier.align(Alignment.CenterVertically))
                    }
                    ErrorText(err)
                }
            }
        }
        item { Text("My listings", fontWeight = FontWeight.SemiBold, fontSize = 16.sp) }
        items(dashboard?.listings ?: emptyList()) { l ->
            Card {
                Column(Modifier.padding(12.dp)) {
                    Text(l.title, fontWeight = FontWeight.Medium)
                    Text("${if (l.vehicleType == "BIKE") "Bike" else "Car"} • ${l.city} • ${l.pincode} • ${formatPaise(l.pricePaise)} • ${l.status}",
                        fontSize = 12.sp)
                    if (l.expiresAt.isNotBlank()) {
                        Text("Valid until ${l.expiresAt.take(10)}", fontSize = 12.sp)
                    }
                    if (l.status == "ACTIVE") {
                        OutlinedButton(
                            onClick = { buyer.renewListing(l.id) },
                            enabled = !paying,
                        ) {
                            Text("Renew 90 days · ₹299")
                        }
                    }
                }
            }
        }
        item { Text("Offers received (buyer contact visible)", fontWeight = FontWeight.SemiBold, fontSize = 16.sp) }
        items(dashboard?.offers ?: emptyList()) { o ->
            Card(colors = CardDefaults.cardColors(containerColor = BbCream)) {
                Column(Modifier.padding(12.dp)) {
                    Text("${o.buyerName} offers ${formatPaise(o.amountPaise)} for “${o.listing_title}”",
                        fontWeight = FontWeight.Medium)
                    Text("List price ${formatPaise(o.listPricePaise)} • Buyer: ${o.buyerPhone} • ${o.buyerEmail} • KYC: ${o.buyerKyc}",
                        fontSize = 12.sp)
                    if (o.status == "PENDING") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = {
                                scope.launch {
                                    try {
                                        ApiClient.api.offerDecision(o.id, mapOf("action" to "ACCEPTED")); onChanged()
                                    } catch (e: Exception) { err = "Action failed" }
                                }
                            }) { Text("Accept") }
                            OutlinedButton(onClick = {
                                scope.launch {
                                    try {
                                        ApiClient.api.offerDecision(o.id, mapOf("action" to "REJECTED")); onChanged()
                                    } catch (e: Exception) { err = "Action failed" }
                                }
                            }) { Text("Reject") }
                        }
                    } else {
                        Text("Status: ${o.status}", fontSize = 12.sp)
                    }
                }
            }
        }
    }
}

@Composable
fun CreateListingTab(kycOk: Boolean, onCreated: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var make by remember { mutableStateOf("") }
    var model by remember { mutableStateOf("") }
    var vehicleType by remember { mutableStateOf("CAR") }
    var catalogEntries by remember { mutableStateOf<List<CatalogEntry>>(emptyList()) }
    var catalogSearch by remember { mutableStateOf("") }
    var catalogOpen by remember { mutableStateOf(false) }
    var year by remember { mutableStateOf("2020") }
    var km by remember { mutableStateOf("40000") }
    var price by remember { mutableStateOf("") } // rupees
    var pincode by remember { mutableStateOf("") }
    var desc by remember { mutableStateOf("") }
    var images by remember { mutableStateOf(listOf<String>()) } // base64
    var busy by remember { mutableStateOf(false) }
    var err by remember { mutableStateOf<String?>(null) }

    val pickImage = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null && images.size < 4) {
            runCatching {
                val bytes = ctx.contentResolver.openInputStream(uri)?.use { it.readBytes() }
                if (bytes != null && bytes.size <= 3 * 1024 * 1024) {
                    images = images + Base64.encodeToString(bytes, Base64.NO_WRAP)
                } else err = "Image too large (max 3 MB)"
            }
        }
    }
    LaunchedEffect(vehicleType) {
        catalogEntries = runCatching { ApiClient.api.catalog(vehicleType).variants }.getOrDefault(emptyList())
    }

    val stateOk = validatePincode(pincode)
    LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (!kycOk) {
            item { Text("Complete identity verification to publish a listing.", color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = vehicleType == "CAR", onClick = { vehicleType = "CAR" }, label = { Text("Car") })
                FilterChip(selected = vehicleType == "BIKE", onClick = { vehicleType = "BIKE" }, label = { Text("Bike") })
            }
            Text(
                if (catalogEntries.isEmpty()) "OEM catalog not loaded; enter make/model manually."
                else "${catalogEntries.size} imported variants; the catalog is not exhaustive.",
                fontSize = 11.sp,
            )
            if (catalogEntries.isNotEmpty()) {
                OutlinedTextField(
                    value = catalogSearch,
                    onValueChange = { catalogSearch = it },
                    label = { Text("Find a manufacturer or variant") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Box {
                val matchingCatalogEntries = catalogEntries.filter {
                    "${it.make} ${it.model} ${it.variant}".contains(catalogSearch, ignoreCase = true)
                }.take(100)
                OutlinedButton(onClick = { catalogOpen = true }, enabled = matchingCatalogEntries.isNotEmpty()) {
                    Text("Choose imported variant")
                }
                DropdownMenu(expanded = catalogOpen, onDismissRequest = { catalogOpen = false }) {
                    matchingCatalogEntries.forEach { entry ->
                        DropdownMenuItem(
                            text = { Text(listOf(entry.make, entry.model, entry.variant).filter { it.isNotBlank() }.joinToString(" ")) },
                            onClick = {
                                make = entry.make
                                model = listOf(entry.model, entry.variant).filter { it.isNotBlank() }.joinToString(" ")
                                catalogOpen = false
                            },
                        )
                    }
                }
            }
        }
        item {
            OutlinedTextField(value = make, onValueChange = { make = it }, label = { Text("Make / manufacturer") },
                singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        item {
            OutlinedTextField(value = model, onValueChange = { model = it }, label = { Text("Model / variant") },
                singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = year, onValueChange = { year = it.filter(Char::isDigit).take(4) },
                    label = { Text("Year") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true, modifier = Modifier.weight(1f))
                OutlinedTextField(value = km, onValueChange = { km = it.filter(Char::isDigit).take(7) },
                    label = { Text("Km driven") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true, modifier = Modifier.weight(1f))
            }
        }
        item {
            OutlinedTextField(value = price, onValueChange = { price = it.filter(Char::isDigit).take(9) },
                label = { Text("List price (₹)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        item {
            OutlinedTextField(value = pincode, onValueChange = { pincode = it.filter(Char::isDigit).take(6) },
                label = { Text("PIN code (Karnataka 56–59xxxx / Goa 403xxx)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true, modifier = Modifier.fillMaxWidth(),
                supportingText = { stateOk?.let { Text("✔ $stateOk", fontSize = 11.sp) } })
        }
        item {
            OutlinedTextField(value = desc, onValueChange = { desc = it.take(500) },
                label = { Text("Description") }, modifier = Modifier.fillMaxWidth())
        }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = { pickImage.launch("image/*") }, enabled = images.size < 4,
                    colors = ButtonDefaults.buttonColors(containerColor = BbNavy)) {
                    Text("Add photo (${images.size}/4)")
                }
                Text("4 images included per listing", fontSize = 11.sp)
            }
        }
        item {
            ErrorText(err)
            Button(
                onClick = {
                    busy = true; err = null
                    scope.launch {
                        try {
                            ApiClient.api.createListing(CreateListingReq(
                                vehicleType = vehicleType,
                                title = "$make $model".trim(),
                                make = make, model = model,
                                year = year.toIntOrNull() ?: 2020,
                                km = km.toIntOrNull() ?: 0,
                                fuel = "Petrol", transmission = "Manual",
                                pricePaise = (price.toLongOrNull() ?: 0) * 100,
                                description = desc, pincode = pincode,
                                city = "", imagesBase64 = images,
                            ))
                            onCreated()
                        } catch (e: Exception) {
                            err = when {
                                e.message?.contains("402") == true -> "No listing credits — buy a pack (₹299)"
                                e.message?.contains("403") == true -> "KYC required first"
                                else -> "Could not publish — check details"
                            }
                        } finally { busy = false }
                    }
                },
                enabled = !busy && kycOk && make.isNotBlank() && model.isNotBlank() &&
                    (price.toLongOrNull() ?: 0) > 0 && stateOk != null,
                colors = ButtonDefaults.buttonColors(containerColor = BbSaffron),
                modifier = Modifier.fillMaxWidth(),
            ) { Text(if (busy) "Publishing…" else "Publish listing (uses 1 paid credit)") }
        }
    }
}
