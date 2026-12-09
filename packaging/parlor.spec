# Built from a prepared tree (tools/pack.mjs): Electron's official linux build plus our app.asar.
%global debug_package %{nil}
%global __strip /bin/true
%global _build_id_links none
%global __requires_exclude ^lib(ffmpeg|EGL|GLESv2|vk_swiftshader|vulkan)\\.so.*$
%global __provides_exclude_from ^/usr/lib/parlor/.*$

Name:           parlor
Version:        %{ver}
Release:        1.luma.1%{?dist}
Summary:        An unofficial LumaUI client for Discord
License:        GPL-3.0-or-later AND MIT AND BSD-3-Clause AND OFL-1.1 AND ISC
URL:            https://github.com/nmcmil/Parlor
Source0:        parlor-%{ver}-linux-%{earch}.tar.gz
ExclusiveArch:  x86_64 aarch64
Requires:       libnotify xdg-desktop-portal

%description
Parlor loads Discord's official web client unchanged and fits it into Luma:
LumaUI window and styling, Figtree, Lucide icons, notifications, dock badge,
tray entry and a share target. No client modification, plugins or API use.

%prep
%setup -q -n parlor-%{ver}-linux-%{earch}

%install
install -d %{buildroot}/usr/lib/parlor
cp -a . %{buildroot}/usr/lib/parlor/
rm -f %{buildroot}/usr/lib/parlor/{parlor.sh,com.simplyluma.Parlor.desktop,com.simplyluma.Parlor.png}
install -Dm755 parlor.sh %{buildroot}%{_bindir}/parlor
install -Dm644 com.simplyluma.Parlor.desktop %{buildroot}%{_datadir}/applications/com.simplyluma.Parlor.desktop
install -Dm644 com.simplyluma.Parlor.png %{buildroot}%{_datadir}/icons/hicolor/512x512/apps/com.simplyluma.Parlor.png

%files
/usr/lib/parlor
%{_bindir}/parlor
%{_datadir}/applications/com.simplyluma.Parlor.desktop
%{_datadir}/icons/hicolor/512x512/apps/com.simplyluma.Parlor.png
