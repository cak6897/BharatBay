package com.bharatbay.app.data

import android.content.Context
import com.bharatbay.app.BuildConfig
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

interface BharatBayApi {
    @POST("auth/otp/request")
    suspend fun otpRequest(@Body body: Map<String, String>): OtpRequestResp

    @POST("auth/otp/verify")
    suspend fun otpVerify(@Body body: Map<String, String>): TokenResp

    @GET("me")
    suspend fun me(): User

    @POST("me")
    suspend fun updateMe(@Body body: Map<String, String>): Map<String, Boolean>

    @POST("kyc/init")
    suspend fun kycInit(@Body body: Map<String, Boolean>): KycInitResp

    @GET("kyc/status")
    suspend fun kycStatus(): KycStatusResp

    @POST("kyc/mock-verify")
    suspend fun kycMockVerify(@Body body: Map<String, String>): KycStatusResp

    @POST("payments/verify")
    suspend fun verifyPayment(@Body body: Map<String, String>): Map<String, String>

    @POST("listings")
    suspend fun createListing(@Body body: CreateListingReq): Listing

    @GET("listings")
    suspend fun search(
        @Query("pincode") pincode: String? = null,
        @Query("radius_km") radiusKm: Int? = null,
        @Query("state") state: String? = null,
        @Query("q") q: String? = null,
        @Query("sort") sort: String? = null,
        @Query("vehicle_type") vehicleType: String? = null,
    ): ListingsResp

    @GET("catalog")
    suspend fun catalog(@Query("type") vehicleType: String): CatalogResp

    @GET("listings/{id}")
    suspend fun listingDetail(@Path("id") id: Long): ListingDetail

    @GET("seller/listings")
    suspend fun myListings(): ListingsResp

    @GET("seller/dashboard")
    suspend fun sellerDashboard(): SellerDashboard

    @POST("offers")
    suspend fun makeOffer(@Body body: Map<String, Long>): BuyerOffer

    @POST("offers/{id}/decision")
    suspend fun offerDecision(@Path("id") id: Long, @Body body: Map<String, String>): Map<String, String>

    @GET("offers/mine")
    suspend fun myOffers(): OffersResp

    @GET("wallet")
    suspend fun wallet(): Wallet

    @POST("packs/purchase")
    suspend fun purchasePack(@Body body: Map<String, String>): PurchaseResp

    @POST("contacts/unmask")
    suspend fun unmask(@Body body: Map<String, Long>): UnmaskResp
}

object ApiClient {
    val json = Json { ignoreUnknownKeys = true; coerceInputValues = true }

    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val token = SessionStore.token
            val req = if (token.isNullOrBlank()) chain.request()
            else chain.request().newBuilder().header("Authorization", "Bearer $token").build()
            chain.proceed(req)
        }
        .build()

    val api: BharatBayApi = Retrofit.Builder()
        .baseUrl(BuildConfig.API_BASE_URL)
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(BharatBayApi::class.java)
}

object SessionStore {
    private const val PREFS = "bharatbay_session"
    var token: String? = null
        private set
    var role: String? = null // "seller" | "buyer"
        private set

    fun init(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        token = prefs.getString("token", null)
        role = prefs.getString("role", null)
    }

    fun save(context: Context, token: String, role: String?) {
        this.token = token
        this.role = role
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString("token", token).putString("role", role).apply()
    }

    fun setRole(context: Context, role: String) {
        this.role = role
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString("role", role).apply()
    }

    fun clear(context: Context) {
        token = null
        role = null
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }
}
