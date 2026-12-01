import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import styled from "styled-components";
import { useThemeMode } from "../theme/ThemeMode";
import { X402 } from "../x402/config";
import { HowItWorks as X402HowItWorks } from "../x402/home/HowItWorks";
import { HelpDialog } from "./HelpDialog";
import { chainColor } from "./route";
import { TESTNET_BUILD, useChainNames, useRouteMaybe } from "./setup";
import { Icon, IconButton, LibButton } from "./ui";

const Bar = styled.header`
  position: sticky;
  top: 0;
  z-index: 10;
  background: var(--surface);
  border-bottom: 1px solid var(--stroke);
  @media (max-width: 640px) {
    position: static;
    /* x402 on a phone: the page titles name Arc Testnet and the start card says whether a wallet is connected, so the
       route pill and "Not connected" give their rows back and the answer starts higher on the first screen */
    &[data-demo="x402"] [data-testid="route"],
    &[data-demo="x402"] [data-testid="account-control"].muted {
      display: none;
    }
  }
`;

const In = styled.div`
  max-width: 1240px;
  margin: 0 auto;
  padding: 10px 16px;
  display: flex;
  align-items: center;
  gap: 12px 20px;
  flex-wrap: wrap;
  @media (max-width: 640px) {
    gap: 8px 12px;
  }
`;

const Brand = styled(NavLink)`
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  color: var(--text);
  text-decoration: none;
  font-weight: 600;
  svg {
    width: 26px;
    height: 26px;
  }
`;

/** The brand and the demo menu. On a phone the menu opens under the brand, the full width of the bar. */
const BrandGroup = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
`;

const SwitchWrap = styled.div`
  @media (min-width: 641px) {
    position: relative;
  }
`;

const SwitchButton = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 4px 10px;
  background: transparent;
  border: 1px solid var(--stroke);
  border-radius: var(--r);
  color: var(--text);
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
  &:hover {
    border-color: var(--stroke-strong);
  }
  &[aria-expanded="true"] {
    background: var(--tint);
    border-color: var(--purple-2);
  }
  svg {
    width: 14px;
    height: 14px;
    transition: transform 0.2s var(--ease-out);
  }
  &[aria-expanded="true"] svg {
    transform: rotate(180deg);
  }
  @media (max-width: 640px) {
    min-height: 44px;
  }
`;

const SwitchMenu = styled.nav`
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 25;
  width: min(400px, calc(100vw - 32px));
  padding: 8px;
  background: var(--surface);
  border: 1px solid var(--stroke-strong);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow);
  animation: demo-menu-in 0.16s var(--ease-out);
  @keyframes demo-menu-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  a {
    display: flex;
    gap: 12px;
    align-items: flex-start;
    padding: 12px;
    border-radius: var(--r);
    color: var(--text);
    text-decoration: none;
  }
  a:hover {
    background: var(--surface-2);
  }
  a[aria-current="true"] {
    background: var(--tint);
  }
  a > svg {
    flex: none;
    width: 28px;
    height: 28px;
    color: var(--text-2);
  }
  a[aria-current="true"] > svg:first-child {
    color: var(--purple-2);
  }
  a > svg.check {
    width: 18px;
    height: 18px;
    margin-top: 3px;
    color: var(--ok);
  }
  .what {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .what b {
    font-weight: 600;
  }
  .what span {
    color: var(--text-2);
    font-size: var(--fs-sm);
  }
`;

const RoutePill = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 4px 12px;
  border: 1px solid var(--stroke);
  border-radius: 999px;
  font-size: var(--fs-sm);
  color: var(--text-2);
  text-decoration: none;
  a& {
    color: var(--text-2);
  }
  a&:hover {
    border-color: var(--stroke-strong);
    color: var(--text);
  }
`;

const Dot = styled.span<{ $c: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  background: ${({ $c }) => $c};
`;

const Tabs = styled.nav`
  display: flex;
  gap: 4px;
  order: 3;
  width: 100%;
  a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 6px 14px;
    border-radius: var(--r);
    color: var(--text-2);
    text-decoration: none;
    font-size: var(--fs-sm);
    font-weight: 600;
  }
  a:hover {
    color: var(--text);
  }
  a[aria-current="page"] {
    background: var(--tint);
    color: var(--text);
    font-weight: 700;
  }
`;

const Right = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
  @media (max-width: 640px) {
    .help-btn .button-text {
      display: none;
    }
    .help-btn {
      padding: 5px 10px;
    }
    .help-btn .button-svg {
      margin-right: 0;
    }
  }
  .help-btn {
    min-height: 44px;
  }
  .help-btn .button-svg {
    fill: none;
    stroke: currentColor;
    color: ${({ theme }) => theme.klerosUIComponentsPrimaryBlue};
  }
`;

const Mark = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <path
      d="M16 2.5l11.7 6.75v13.5L16 29.5 4.3 22.75V9.25z"
      fill="none"
      stroke="var(--purple-2)"
      strokeWidth="2.2"
      strokeLinejoin="round"
    />
    <path
      d="M10.5 16.5l3.8 3.6 7.4-8.2"
      fill="none"
      stroke="var(--text)"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const demoIcon = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

type DemoId = "bulb" | "x402";

const DEMOS: { id: DemoId; name: string; to: string; text: string; icon: React.ReactNode }[] = [
  {
    id: "bulb",
    name: "Gateway Lightbulb",
    to: "/",
    text: "Ask Kleros Court to switch a light bulb, across two chains.",
    icon: (
      <svg {...demoIcon}>
        <path d="M9 18h6M10 21h4" />
        <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" />
      </svg>
    ),
  },
  {
    id: "x402",
    name: "x402 escrow",
    to: "/x402",
    text: "Buy a test picture. If the file is wrong, dispute it in court.",
    icon: (
      <svg {...demoIcon}>
        <rect x="3" y="6" width="18" height="13" rx="2" />
        <path d="M3 10h18M7 15h4" />
      </svg>
    ),
  },
];

/** The demo pages live under /x402; everything else is the lightbulb demo. */
export const demoOf = (pathname: string): DemoId => (/^\/x402(\/|$)/.test(pathname) ? "x402" : "bulb");

/** The brand's menu: a disclosure of links to each demo, the current one marked. Escape or a click outside closes it. */
const DemoSwitcher: React.FC<{ current: DemoId }> = ({ current }) => {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  // Up and down move between the demos; Tab leaves the menu as usual.
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const links = [...(menu.current?.querySelectorAll("a") ?? [])];
    if (!links.length) return;
    e.preventDefault();
    const at = links.indexOf(document.activeElement as HTMLAnchorElement);
    const next = at < 0 ? 0 : (at + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length;
    links[next].focus();
  };
  const cur = DEMOS.find((d) => d.id === current)!;
  return (
    <SwitchWrap ref={wrap} onKeyDown={open ? arrows : undefined}>
      <SwitchButton
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="demo-menu"
        onClick={() => setOpen((o) => !o)}
        data-testid="demo-switcher"
      >
        <span className="visually-hidden">Demo: </span>
        {cur.name}
        <svg {...demoIcon} strokeWidth={2.2}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </SwitchButton>
      {open && (
        <SwitchMenu id="demo-menu" ref={menu} aria-label="Choose a demo" data-testid="demo-menu">
          <ul>
            {DEMOS.map((d) => (
              <li key={d.id}>
                <Link to={d.to} aria-current={d.id === current ? "true" : undefined} onClick={() => setOpen(false)}>
                  {d.icon}
                  <span className="what">
                    <b>{d.name}</b>
                    <span>{d.text}</span>
                  </span>
                  {d.id === current && <Icon.check className="check" />}
                </Link>
              </li>
            ))}
          </ul>
        </SwitchMenu>
      )}
    </SwitchWrap>
  );
};

export const TopBar: React.FC<{ account?: React.ReactNode }> = ({ account }) => {
  const names = useChainNames();
  const route = useRouteMaybe();
  const loc = useLocation();
  const { name, toggle } = useThemeMode();
  const [help, setHelp] = useState(false);
  const demo = demoOf(loc.pathname);
  // Each demo has its own "How it works": moving to the other demo (the back button, say) closes the open one.
  useEffect(() => setHelp(false), [demo]);
  const bar = useRef<HTMLElement>(null);
  // Sticky things below the bar (and anything scrolled into view) keep clear of it: --bar-h is its height while it sticks.
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const mq = window.matchMedia("(max-width: 640px)");
    const set = () => document.documentElement.style.setProperty("--bar-h", mq.matches ? "0px" : `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    mq.addEventListener("change", set);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", set);
    };
  }, []);
  const closeHelp = useCallback(() => setHelp(false), []);
  const onRequest = loc.pathname === "/";
  const pillBody = (
    <>
      <Dot $c={route ? chainColor(route.from) : "#0052ff"} />
      {route ? route.pill : TESTNET_BUILD ? "Public testnet" : "Local devnet"}
      <Dot $c={route ? chainColor(route.to) : "#28a0f0"} />
    </>
  );
  return (
    <Bar ref={bar} data-demo={demo}>
      <In>
        <BrandGroup>
          <Brand to={demo === "x402" ? "/x402" : "/"} end aria-label={`Kleros, ${demo === "x402" ? "x402 escrow" : "Gateway Lightbulb"} home`}>
            <Mark />
            <span>Kleros</span>
          </Brand>
          <DemoSwitcher current={demo} />
        </BrandGroup>
        {demo === "x402" ? (
          <RoutePill data-testid="route" title="The x402 demo pays on Arc; its court cases go to Arbitrum Sepolia">
            <Dot $c={chainColor({ id: X402.arcChainId, key: "foreign" })} />
            Testnet · Arc Testnet → Arbitrum Sepolia
            <Dot $c={chainColor({ id: X402.homeChainId, key: "home" })} />
          </RoutePill>
        ) : onRequest && route ? (
          <RoutePill as={Link} to={{ pathname: "/", hash: "#network-route" }} data-testid="route" aria-label={`${route.pill}. Go to the network route`}>
            {pillBody}
          </RoutePill>
        ) : (
          <RoutePill
            as={loc.pathname.startsWith("/track/") ? "a" : "span"}
            href={loc.pathname.startsWith("/track/") ? "#track-route" : undefined}
            data-testid="route"
            title="The route of the tracked request"
            aria-label={loc.pathname.startsWith("/track/") ? `${route?.pill ?? (TESTNET_BUILD ? "Public testnet" : "Local devnet")}. Go to this request's route` : undefined}
          >
            {pillBody}
          </RoutePill>
        )}
        <Right>
          {account}
          <LibButton
            className="help-btn"
            small
            variant="secondary"
            text="How it works"
            aria-label="How it works"
            aria-haspopup="dialog"
            type="button"
            Icon={Icon.help}
            onClick={() => setHelp(true)}
          />
          <IconButton
            type="button"
            aria-label={`Switch to the ${name === "dark" ? "light" : "dark"} theme`}
            data-testid="theme-toggle"
            onClick={toggle}
          >
            {name === "dark" ? <Icon.sun /> : <Icon.moon />}
          </IconButton>
        </Right>
        {demo === "x402" ? (
          <Tabs aria-label="Pages">
            {/* a payment's page is reached from Home's lists, so Home is the current page there too */}
            <Link to="/x402" aria-current={/^\/x402(\/payment(\/|$)|\/?$)/.test(loc.pathname) ? "page" : undefined}>
              Home
            </Link>
            <NavLink to="/x402/buy">Buy a test picture</NavLink>
          </Tabs>
        ) : (
          <Tabs aria-label="Pages">
            <NavLink to="/" end>
              Request
            </NavLink>
            {/* /case/<number> finds a request for Track, so Track is the current page there too */}
            <Link to="/track" aria-current={/^\/(track|case)(\/|$)/.test(loc.pathname) ? "page" : undefined}>
              Track
            </Link>
          </Tabs>
        )}
      </In>
      {demo === "bulb" ? <HelpDialog open={help} onClose={closeHelp} names={names} /> : <X402HowItWorks open={help} onClose={closeHelp} />}
    </Bar>
  );
};
