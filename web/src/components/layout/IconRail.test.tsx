import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IconRail } from "./IconRail";
import { THEME_STORAGE_KEY } from "@/lib/theme";
import { useWorkspaceStore } from "@/stores/workspace";

// Signing out reaches the account store too; these tests never do.
vi.mock('@/app/player/services', () => ({ useServices: () => ({ account: { session: { current: { kind: 'none' } } } }) }))
const platform = vi.hoisted(() => ({ native: false }));
vi.mock('@/platform/runtime', () => ({ isNative: () => platform.native, isNativeEntry: () => platform.native }));

// Wrap in router + query client since IconRail uses useNavigate / useLocation and react-query
function renderWithRouter(ui: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/game/g']}><Routes><Route path="/game/:id" element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("IconRail", () => {
  beforeEach(() => {
    platform.native = false;
    useWorkspaceStore.setState({
      mode: "build",
      settingsPanelOpen: false,
    });
  });

  it("leads back to the games and says what each item is", () => {
    renderWithRouter(<IconRail />);
    const rail = within(screen.getByTestId("icon-rail-desktop"));
    expect(rail.getByRole("link", { name: "Games" })).toHaveAttribute("href", "/dashboard?view=organize");
    for (const name of ["Build", "Monitor", "Review", "Settings"]) expect(rail.getByRole("button", { name })).toHaveTextContent(name);
  });

  it('leaves the theme on the device setting until the organizer picks one', async () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    renderWithRouter(<IconRail />);

    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();

    const toggle = screen.getByTestId('theme-toggle-btn');
    expect(toggle).toHaveAccessibleName('Switch to dark mode');
    await userEvent.click(toggle);
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(toggle).toHaveAccessibleName('Switch to light mode');

    await userEvent.click(toggle);
    expect(document.documentElement).not.toHaveClass('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('uses five native phone items: three modes, settings and a combined home/account entry', () => {
    platform.native = true;
    renderWithRouter(<IconRail />);
    const nav = within(screen.getByTestId('icon-rail-mobile'));
    expect(nav.queryByTestId('nfc-tags-btn')).not.toBeInTheDocument();
    expect(nav.getByTestId('settings-btn')).toBeInTheDocument();
    expect(nav.getAllByRole('button')).toHaveLength(5);
    expect(nav.queryByTestId('language-picker-btn')).not.toBeInTheDocument();
  });

  it("removes the separate mobile PF button in favor of the account menu", () => {
    renderWithRouter(<IconRail />);
    const nav = within(screen.getByTestId('icon-rail-mobile'));
    expect(nav.queryByLabelText('Dashboard')).not.toBeInTheDocument();
    expect(nav.getByTestId('user-avatar-btn')).toBeInTheDocument();
  });

  it("shows the three organizer modes", () => {
    renderWithRouter(<IconRail />);
    expect(screen.getAllByLabelText("Build").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Monitor").length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Review").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Results")).toBeNull();
  });

  it("keeps Monitor marked while its results are open (OW-32)", () => {
    useWorkspaceStore.getState().setMode("results");
    renderWithRouter(<IconRail />);
    for (const button of screen.getAllByTestId("mode-command")) expect(button).toHaveAttribute("aria-pressed", "true");
    useWorkspaceStore.getState().reset();
  });

  it("offers the game settings", () => {
    renderWithRouter(<IconRail />);
    expect(screen.getAllByTestId("settings-btn").length).toBeGreaterThan(0);
  });
});
