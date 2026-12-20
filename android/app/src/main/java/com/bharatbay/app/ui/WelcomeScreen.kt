package com.bharatbay.app.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

@Composable
fun BharatBayLogo(size: androidx.compose.ui.unit.Dp) {
    Canvas(Modifier.size(size)) {
        val r = this.size.minDimension / 2f
        val c = Offset(this.size.width / 2f, this.size.height / 2f)
        // Navy ocean disc
        drawCircle(Brush.verticalGradient(listOf(BbNavy, BbNavyDark)), radius = r, center = c)
        // Saffron sun-arc (bay horizon)
        drawArc(
            color = BbSaffron,
            startAngle = 180f, sweepAngle = 180f, useCenter = false,
            topLeft = Offset(c.x - r * 0.62f, c.y - r * 0.30f),
            size = androidx.compose.ui.geometry.Size(r * 1.24f, r * 1.24f),
            style = Stroke(width = r * 0.10f),
        )
        // Cream boat hull
        val hull = Path().apply {
            moveTo(c.x - r * 0.34f, c.y + r * 0.10f)
            lineTo(c.x + r * 0.34f, c.y + r * 0.10f)
            lineTo(c.x + r * 0.18f, c.y + r * 0.30f)
            lineTo(c.x - r * 0.18f, c.y + r * 0.30f)
            close()
        }
        drawPath(hull, BbCream)
        // Mast + sail
        drawLine(BbCream, Offset(c.x, c.y + r * 0.10f), Offset(c.x, c.y - r * 0.34f), strokeWidth = r * 0.05f)
        val sail = Path().apply {
            moveTo(c.x, c.y - r * 0.34f)
            lineTo(c.x + r * 0.26f, c.y + r * 0.04f)
            lineTo(c.x, c.y + r * 0.04f)
            close()
        }
        drawPath(sail, BbSaffron)
    }
}

@Composable
fun WelcomeScreen(onDone: () -> Unit) {
    LaunchedEffect(Unit) {
        delay(2200)
        onDone()
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Brush.verticalGradient(listOf(BbNavy, BbNavyDark))),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        BharatBayLogo(140.dp)
        Spacer(Modifier.height(24.dp))
        Row {
            Text("Bharat", color = BbCream, fontSize = 40.sp, fontWeight = FontWeight.Bold)
            Text("Bay", color = BbSaffron, fontSize = 40.sp, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(8.dp))
        Text("Karnataka • Goa", color = Color(0xFFB0C4DE), fontSize = 15.sp)
        Text("Buy & sell used cars, direct and verified", color = Color(0xFFB0C4DE), fontSize = 13.sp)
        Spacer(Modifier.height(40.dp))
        Text("© gr8Holdings India Private Limited, 2027", color = Color(0xFF6B8CAE), fontSize = 11.sp)
        Text("All rights reserved.", color = Color(0xFF6B8CAE), fontSize = 11.sp)
    }
}

@Composable
fun RoleSelectScreen(onPick: (String) -> Unit, onLogout: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(BbCream)
            .padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        BharatBayLogo(90.dp)
        Spacer(Modifier.height(16.dp))
        Text("Continue as", fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = BbNavy)
        Spacer(Modifier.height(24.dp))
        Button(onClick = { onPick("seller") }, modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = BbNavy)) {
            Text("I want to SELL a car", fontSize = 16.sp)
        }
        Spacer(Modifier.height(12.dp))
        Button(onClick = { onPick("buyer") }, modifier = Modifier.fillMaxWidth(),
            colors = ButtonDefaults.buttonColors(containerColor = BbSaffron)) {
            Text("I want to BUY a car", fontSize = 16.sp)
        }
        Spacer(Modifier.height(32.dp))
        androidx.compose.material3.TextButton(onClick = onLogout) { Text("Log out", color = BbNavy) }
    }
}
