import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AlixLogo from '../common/AlixLogo';
import { useAuth } from '../../context/AuthContext';
import {
  Compass,
  GraduationCap,
  Play,
  PenTool,
  Gamepad2,
  Search,
  Plus,
  LogOut,
  ChevronDown,
  ShieldCheck,
  LineChart,
  Menu,
  X,
  BookOpen,
  Bell,
  Sparkles,
  LayoutDashboard,
} from 'lucide-react';

export const Navbar: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isAuthenticated, logout } = useAuth();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close profile dropdown on Escape or outside click
  useEffect(() => {
    if (!isDropdownOpen && !isMobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDropdownOpen(false);
        setIsMobileMenuOpen(false);
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [isDropdownOpen, isMobileMenuOpen]);

  // Close mobile menu on route change
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsDropdownOpen(false);
  }, [location.pathname, location.search]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/dashboard?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  const handleLogout = () => {
    logout();
    setIsDropdownOpen(false);
    setIsMobileMenuOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-sm border-b border-[#E5E5E5] select-none text-[#252525] shadow-xs">
      <a href="#main-content" className="alix-skip-link">
        Skip to main content
      </a>
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Brand Logo */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0">
          <Link
            to={isAuthenticated ? '/dashboard' : '/'}
            className="flex items-center gap-2 group transition-transform duration-150 active:scale-[0.98] shrink-0"
          >
            <AlixLogo variant="primary" size="md" withTagline={true} withCompanyTag={false} />
          </Link>
        </div>

        {/* Center: Search Bar (Desktop) */}
        <form onSubmit={handleSearchSubmit} role="search" className="hidden md:flex flex-1 max-w-md lg:max-w-lg mx-4">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-[#626262] absolute left-3.5 top-2.5 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              name="q"
              aria-label="Search public quizzes and rosters"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search public quizzes & rosters…"
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#F7F7F8] hover:bg-white text-sm text-[#252525] placeholder-[#626262] font-normal border border-[#E5E5E5] outline-none focus:bg-white focus:border-[#46178F] focus:ring-2 focus:ring-[#46178F]/15 transition-[background-color,border-color,box-shadow] duration-150"
            />
          </div>
        </form>

        {/* Right: Actions, Create Button & Profile */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* Quick Join Game PIN Link */}
          <Link
            to="/join"
            className="hidden sm:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 shadow-[0_2px_0_#CBD5E1] bg-white hover:bg-slate-50 text-[#252525] font-heading font-bold text-xs sm:text-sm active:translate-y-0.5 active:shadow-none transition-[transform,background-color,box-shadow] duration-150 cursor-pointer"
          >
            <span className="flex items-center gap-0.5 text-[10px]" aria-hidden="true">
              <span className="text-[#E21B5A]">▲</span>
              <span className="text-[#1368CE]">◆</span>
              <span className="text-[#E66C1C]">●</span>
              <span className="text-[#00A6A6]">■</span>
            </span>
            <span>Join PIN</span>
          </Link>

          {isAuthenticated && user ? (
            <>
              {/* Admin Portal Button - Strictly for Platform Admin (rkalixadmin@gmail.com) */}
              {user.role === 'admin' && (
                <Link
                  to="/admin"
                  className="hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 shadow-[0_3px_0_#B45309] active:translate-y-0.5 active:shadow-none text-white text-xs font-heading font-bold transition-[transform,background-color,box-shadow] duration-150 cursor-pointer"
                  title="Platform Admin & AI Gateway Settings"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                  <span>Admin Portal</span>
                </Link>
              )}

              {/* Signature ALIX-Blue Tactile Create Button */}
              <Link
                to="/create"
                className="inline-flex items-center gap-1.5 min-h-[38px] bg-[#1368CE] hover:bg-[#0E58B3] shadow-[0_3px_0_#093D7E] active:translate-y-0.5 active:shadow-none text-white font-heading font-bold text-xs sm:text-sm px-4 py-2 rounded-xl transition-[transform,background-color,box-shadow] duration-150 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                <span>Create</span>
              </Link>

              {/* Profile Dropdown */}
              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                  aria-expanded={isDropdownOpen}
                  aria-haspopup="menu"
                  aria-label="Account menu"
                  className="flex items-center gap-1.5 min-h-[40px] px-1.5 py-1 rounded-xl hover:bg-[#F3F3F3] transition-colors duration-150 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-full bg-[#46178F] text-white flex items-center justify-center font-bold text-xs shadow-xs">
                    {user.avatarInitials}
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#626262] hidden sm:block transition-transform duration-150 ${
                      isDropdownOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {isDropdownOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 bg-white text-[#252525] rounded-xl shadow-xl border border-[#E5E5E5] p-3 z-50 origin-top-right animate-scale-in"
                  >
                    <div className="pb-3 border-b border-[#E5E5E5]">
                      <p className="text-sm font-semibold text-[#252525] truncate">{user.name}</p>
                      <p className="text-xs text-[#626262] truncate mt-0.5">{user.email}</p>
                      <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-50 text-[11px] font-medium text-[#46178F]">
                        <GraduationCap className="w-3 h-3" />
                        <span className="truncate">{user.institution}</span>
                      </div>
                    </div>

                    <div className="py-2 space-y-1">
                      <Link
                        to="/dashboard"
                        onClick={() => setIsDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#252525] hover:bg-[#F3F3F3] rounded-lg font-bold transition-colors"
                      >
                        <LayoutDashboard className="w-3.5 h-3.5 text-[#46178F]" />
                        <span>Faculty Dashboard</span>
                      </Link>
                      <Link
                        to="/discover"
                        onClick={() => setIsDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#252525] hover:bg-[#F3F3F3] rounded-lg font-medium transition-colors"
                      >
                        <Compass className="w-3.5 h-3.5 text-[#1368CE]" />
                        <span>Discover Activities</span>
                      </Link>
                      <Link
                        to="/create"
                        onClick={() => setIsDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#252525] hover:bg-[#F3F3F3] rounded-lg font-medium transition-colors"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-[#46178F]" />
                        <span>Question Banks & Creator</span>
                      </Link>
                      <Link
                        to="/dashboard?view=rosters"
                        onClick={() => setIsDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#252525] hover:bg-[#F3F3F3] rounded-lg font-medium transition-colors"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-[#00A6A6]" />
                        <span>Class Rosters & Anti-Proxy</span>
                      </Link>
                      <Link
                        to="/insights"
                        onClick={() => setIsDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#252525] hover:bg-[#F3F3F3] rounded-lg font-medium transition-colors"
                      >
                        <LineChart className="w-3.5 h-3.5 text-[#1368CE]" />
                        <span>Classroom Insights</span>
                      </Link>
                      {user.role === 'admin' && (
                        <Link
                          to="/admin"
                          onClick={() => setIsDropdownOpen(false)}
                          className="flex items-center justify-between px-2.5 py-1.5 text-xs text-amber-900 bg-amber-50 hover:bg-amber-100 rounded-lg font-semibold transition-colors"
                        >
                          <span className="flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                            <span>Platform Admin & Keys</span>
                          </span>
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 font-bold">
                            Active
                          </span>
                        </Link>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[#E5E5E5]">
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                to="/login"
                className="hidden sm:inline-flex px-3 py-2 text-[#252525] hover:text-[#46178F] font-semibold text-xs sm:text-sm transition-colors whitespace-nowrap"
              >
                Log in
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center min-h-[38px] px-3 sm:px-4 py-2 rounded-xl bg-[#46178F] hover:bg-[#3D147D] shadow-[0_3px_0_#2D0F5E] active:translate-y-0.5 active:shadow-none text-white font-heading font-bold text-xs sm:text-sm transition-[transform,background-color,box-shadow] duration-150 cursor-pointer whitespace-nowrap"
              >
                <span className="sm:hidden">Sign up</span>
                <span className="hidden sm:inline">Sign up FREE</span>
              </Link>
            </div>
          )}

          {/* Mobile Hamburger Toggle Button */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-expanded={isMobileMenuOpen}
            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#252525] hover:bg-[#F3F3F3] transition-colors cursor-pointer"
          >
            {isMobileMenuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {isMobileMenuOpen && (
        <div className="md:hidden border-t border-[#E5E5E5] bg-white text-[#252525] p-4 space-y-4 animate-fade-in shadow-xl">
          {/* Mobile Search */}
          <form onSubmit={handleSearchSubmit} className="w-full">
            <div className="relative w-full">
              <Search className="w-4 h-4 text-[#626262] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search quizzes & rosters..."
                className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#F7F7F8] text-xs text-[#252525] placeholder-[#626262] font-normal border border-[#E5E5E5] outline-none"
              />
            </div>
          </form>

          {isAuthenticated && user && (
            <div className="p-3 rounded-xl bg-[#F7F7F8] border border-[#E5E5E5] flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#46178F] text-white flex items-center justify-center font-bold text-xs">
                {user.avatarInitials}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-[#252525] truncate">{user.name}</div>
                <div className="text-[11px] text-[#626262] truncate">{user.email}</div>
              </div>
            </div>
          )}

          {/* Mobile Navigation Links */}
          <nav className="space-y-1">
            <Link
              to="/dashboard"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex items-center gap-2.5 p-2.5 rounded-lg text-sm font-medium text-[#252525] hover:bg-[#F3F3F3]"
            >
              <LayoutDashboard className="w-4 h-4 text-[#46178F]" />
              <span>Faculty Dashboard</span>
            </Link>

            <Link
              to="/discover"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex items-center gap-2.5 p-2.5 rounded-lg text-sm font-medium text-[#252525] hover:bg-[#F3F3F3]"
            >
              <Compass className="w-4 h-4 text-[#1368CE]" />
              <span>Discover Activities</span>
            </Link>

            <Link
              to="/dashboard?view=rosters"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex items-center gap-2.5 p-2.5 rounded-lg text-sm font-medium text-[#252525] hover:bg-[#F3F3F3]"
            >
              <ShieldCheck className="w-4 h-4 text-[#00A6A6]" />
              <span>Class Rosters & Anti-Proxy</span>
            </Link>

            <Link
              to="/create"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex items-center gap-2.5 p-2.5 rounded-lg text-sm font-medium text-[#252525] hover:bg-[#F3F3F3]"
            >
              <PenTool className="w-4 h-4 text-[#1368CE]" />
              <span>Make Quiz</span>
            </Link>

            <Link
              to="/insights"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex items-center gap-2.5 p-2.5 rounded-lg text-sm font-medium text-[#252525] hover:bg-[#F3F3F3]"
            >
              <LineChart className="w-4 h-4 text-[#6F2DBD]" />
              <span>Reports & Insights</span>
            </Link>

            <Link
              to="/join"
              onClick={() => setIsMobileMenuOpen(false)}
              className="flex items-center justify-center gap-2 p-2.5 rounded-lg bg-[#1368CE] text-white font-semibold text-sm shadow-xs"
            >
              <Gamepad2 className="w-4 h-4" />
              <span>Join PIN</span>
            </Link>
          </nav>

          {isAuthenticated ? (
            <button
              type="button"
              onClick={handleLogout}
              className="w-full py-2.5 rounded-lg bg-rose-50 text-rose-600 border border-rose-200 font-semibold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E5E5E5]">
              <Link
                to="/login"
                onClick={() => setIsMobileMenuOpen(false)}
                className="py-2 rounded-lg bg-[#F3F3F3] text-[#252525] text-center font-medium text-xs"
              >
                Log In
              </Link>
              <Link
                to="/register"
                onClick={() => setIsMobileMenuOpen(false)}
                className="py-2 rounded-lg bg-[#46178F] text-white text-center font-semibold text-xs"
              >
                Sign up FREE
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
};

export default Navbar;
