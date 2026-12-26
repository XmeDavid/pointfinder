import SwiftUI

struct MainTabView: View {
    @Environment(AppState.self) private var appState
    @Environment(LocaleManager.self) private var locale
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("com.prayer.pointfinder.permissionDisclosureSeen") private var disclosureSeen = false
    @State private var showDisclosure = false
    @State private var selectedTab = 0

    var body: some View {
        VStack(spacing: 0) {
            // Offline banner
            if !appState.isOnline {
                OfflineBanner()
            }

            TabView(selection: $selectedTab) {
                GameMapView()
                    .tag(0)
                    .tabItem {
                        Label(locale.t("common.map"), systemImage: "map.fill")
                    }

                CheckInTabView()
                    .tag(1)
                    .tabItem {
                        Label(locale.t("common.checkIn"), systemImage: "mappin.and.ellipse")
                    }

                SettingsView()
                    .tag(2)
                    .tabItem {
                        Label(locale.t("common.settings"), systemImage: "gearshape.fill")
                    }
            }
        }
        .onAppear {
            let appearance = UITabBarAppearance()
            appearance.configureWithDefaultBackground()
            UITabBar.appearance().standardAppearance = appearance
            UITabBar.appearance().scrollEdgeAppearance = appearance
        }
        .onChange(of: appState.pendingDeepLinkBaseId) {
            if appState.pendingDeepLinkBaseId != nil {
                selectedTab = 1
            }
        }
        .onChange(of: appState.pendingJoinLink, initial: true) { _, link in
            if link?.baseId != nil { selectedTab = 1 }
        }
        // Top-level snapshot refresh on foreground. Catches every tab
        // (Map / CheckIn / Settings) so no player screen is left behind.
        // Runs alongside `MobileRealtimeClient.ensureConnected()` (wired on
        // individual screens) — the socket ping verifies connectivity, the
        // snapshot reconciles state. Both are called on foreground because
        // a healthy socket is not a guarantee of fresh state.
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                Task { await appState.refreshFromSnapshot() }
            }
        }
        .onAppear {
            if appState.pendingDeepLinkBaseId != nil {
                selectedTab = 1
            }
            if !disclosureSeen {
                showDisclosure = true
            }
        }
        .sheet(isPresented: $showDisclosure) {
            PermissionDisclosureView {
                disclosureSeen = true
                showDisclosure = false
                appState.requestPermissionsAfterDisclosure()
            }
        }
    }
}

// MARK: - Offline Banner

struct OfflineBanner: View {
    @Environment(LocaleManager.self) private var locale

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.slash")
                .font(.subheadline)
            Text(locale.t("offline.banner"))
                .font(.caption)
            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(Color.orange)
        .foregroundStyle(.white)
    }
}

#Preview {
    MainTabView()
        .environment(AppState())
        .environment(LocaleManager())
}
