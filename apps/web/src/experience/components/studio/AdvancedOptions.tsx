import { useState } from "react";
import { ChevronDown, Clock3, Globe, X, Search, Check } from "lucide-react";
import { mapCountries } from "../WorldMap";
import { RangeStepper } from "../RangeStepper";
import type { FreshCampaign } from "../../pages/AdvertiserPage";

const countries = mapCountries
  .filter((c) => c.name !== "Coastal cluster")
  .map((c) => c.name)
  .sort();

export function AdvancedOptions({
  campaign,
  onChange,
}: {
  campaign: FreshCampaign;
  onChange: (values: Partial<FreshCampaign>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const chosen = campaign.countries || [];
  return (
    <section className="advanced-options">
      <button
        className="advanced-toggle"
        data-testid="advanced-options-toggle"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        Advanced options
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="advanced-body">
          <div className="advanced-duration">
            <label htmlFor="duration-range">
              <Clock3 size={13} />
              View duration
              <strong className="mono" data-testid="campaign-duration-value">
                {campaign.duration_seconds || 5}s
              </strong>
            </label>
            <RangeStepper
              id="duration-range"
              min={2}
              max={15}
              step={1}
              unit="second"
              aria-label="View duration"
              data-testid="campaign-duration-slider"
              value={campaign.duration_seconds || 5}
              onChange={(seconds) => onChange({ duration_seconds: seconds })}
            />
            <div className="range-ends mono">
              <span>2s</span>
              <span>15s</span>
            </div>
          </div>
          <div className="country-targeting">
            <div className="control-label">
              <Globe size={12} />
              GEOGRAPHY
            </div>
            <button
              className={`all-countries ${!chosen.length ? "selected" : ""}`}
              data-testid="target-all-countries"
              onClick={() => onChange({ countries: [] })}
            >
              All regions
              {!chosen.length && <Check size={12} />}
            </button>
            {chosen.length > 0 && (
              <div className="selected-geographies">
                {chosen.map((name) => (
                  <button
                    key={name}
                    data-testid={`remove-country-${name}`}
                    onClick={() => onChange({ countries: chosen.filter((c) => c !== name) })}
                  >
                    {name}
                    <X size={10} />
                  </button>
                ))}
              </div>
            )}
            <div className="country-search">
              <Search size={12} />
              <input
                aria-label="Search target countries"
                data-testid="country-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a country"
              />
            </div>
            <div className="country-options">
              {countries
                .filter((c) => c.toLowerCase().includes(query.toLowerCase()))
                .map((name) => (
                  <button
                    key={name}
                    data-testid={`target-country-${name}`}
                    className={chosen.includes(name) ? "selected" : ""}
                    disabled={!chosen.includes(name) && chosen.length >= 30}
                    onClick={() =>
                      onChange({
                        countries: chosen.includes(name)
                          ? chosen.filter((c) => c !== name)
                          : [...chosen, name],
                      })
                    }
                  >
                    <span>{name}</span>
                    <i>{chosen.includes(name) && <Check size={10} />}</i>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
