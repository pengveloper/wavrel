import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.wavrel.relay"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.wavrel.relay"
        minSdk = 31 // Rokid's CXR-L SDK needs Android 12 or later
        targetSdk = 35
        versionCode = 12
        versionName = "0.11.0"
        // Shown in the diagnostics text, so a report says which Rokid SDK the app was built with.
        buildConfigField("String", "CXR_L_VERSION", "\"${property("rokidCxrLinkVersion")}\"")
    }

    buildFeatures {
        buildConfig = true
    }

    // Release builds are signed only in the release workflow, which loads the key from
    // Parameter Store into a temporary file. Nothing about the key is in this repository.
    val releaseKeystore = System.getenv("WAVREL_RELAY_KEYSTORE")
    signingConfigs {
        if (releaseKeystore != null) {
            create("release") {
                storeFile = file(releaseKeystore)
                storeType = "PKCS12"
                storePassword = System.getenv("WAVREL_RELAY_KEYSTORE_PASSWORD")
                keyAlias = "wavrel-relay"
                keyPassword = System.getenv("WAVREL_RELAY_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (releaseKeystore != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    // The release build's lint step pulls extra tool dependencies that the repositories this
    // build allows do not serve; the debug build, which CI tests on an emulator, has no such step.
    lint {
        checkReleaseBuilds = false
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "META-INF/DEPENDENCIES")
    }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}

dependencies {
    // Rokid's public phone SDK (CXR-L): talks to the glasses through the Rokid companion app.
    implementation("com.rokid.cxr:client-l:${property("rokidCxrLinkVersion")}")
    implementation("com.google.code.gson:gson:2.10.1")

    implementation("org.eclipse.paho:org.eclipse.paho.client.mqttv3:1.2.5")

    testImplementation("junit:junit:4.13.2")
}
