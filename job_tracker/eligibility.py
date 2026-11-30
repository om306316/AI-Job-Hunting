import re
from typing import Optional

from .models import Job


INDIA = re.compile(
    r"\b(india|bengaluru|bangalore|hyderabad|pune|gurugram|gurgaon|noida|"
    r"delhi(?: ncr)?|mumbai|chennai|kolkata|ahmedabad|kochi|coimbatore|"
    r"thiruvananthapuram|trivandrum|bhubaneswar|indore|jaipur|chandigarh)\b", re.I)
EXCLUDED = re.compile(
    r"\b(intern(?:ship)?s?|graduates?|new[- ]grads?|entry[- ]level|junior|fresher|"
    r"senior|sr\.?|staff|principal|distinguished|lead|manager|director|"
    r"head|architect|apprentice)\b|\b(?:sde|engineer)\s*[- ]?(?:i|1)\b", re.I)
SOFTWARE = re.compile(
    r"\b(software|backend|back[- ]end|full[- ]?stack|platform|sde(?:[- ]?(?:ii|2))?)\b", re.I)
LEVEL2 = re.compile(
    r"\bsde\s*[- ]?(?:ii|2)\b|\b(?:software|software dev(?:elopment)?|backend|"
    r"full[- ]?stack|platform)\s+engineer\s*[- ,]?(?:ii|2)\b", re.I)
YEARS = re.compile(
    r"\b(\d{1,2})(?:\s*(?:-|\u2013|\u2014|to)\s*(\d{1,2}))?\s*(\+|plus|or more|minimum)?"
    r"\s*years?(?:\s+of)?\s+(?:relevant\s+|professional\s+|hands[- ]on\s+|non-internship\s+)*"
    r"(?:experience|software|development|programming|engineering|building|designing)", re.I)


def experience(description: str) -> Optional[str]:
    matches = list(YEARS.finditer(description))
    return "; ".join(dict.fromkeys(m.group(0) for m in matches)) or None


def evaluate(job: Job, require_verified=True) -> bool:
    job.evidence = []
    job.rejection = None

    def reject(reason):
        job.rejection = reason
        return False

    if EXCLUDED.search(job.title) or (job.level and EXCLUDED.search(job.level)):
        return reject("Excluded seniority or entry-level title/metadata")
    if not SOFTWARE.search(job.title) or not re.search(
            r"engineer|developer|\bsde(?:[- ]?(?:ii|2))?\b", job.title, re.I):
        return reject("Not a software/backend/full-stack/platform engineering role")
    if job.country and job.country.upper() not in ("IN", "IND", "INDIA"):
        return reject("Explicit country is outside India")
    if not re.search(r"\bindia\b", job.location, re.I) and re.search(
            r"\b(pakistan|canada|united states|usa|united kingdom|singapore|australia)\b",
            job.location, re.I):
        return reject("Location names an outside-India country")
    if not INDIA.search(job.location) and (job.country or "").upper() not in ("IN", "IND", "INDIA"):
        return reject("India location unverified; remote alone is insufficient")
    job.evidence.append("Official location: " + job.location)
    if re.search(r"\b(part[- ]time|contract(?:or)?|temporary|internship)\b",
                 job.employment or "", re.I):
        return reject("Not full-time")
    fulltime = re.search(r"\bfull[\s_-]*time\b", job.employment or "", re.I)
    description_type = re.search(
        r"^\s*full[\s_-]*time\b|\b(?:employment|job) (?:type|schedule)\s*[:=-]\s*full[\s_-]*time\b|"
        r"\bthis (?:is|role|position)\b.{0,40}\bfull[\s_-]*time\b", job.description, re.I)
    if not fulltime and not description_type:
        return reject("Full-time employment unavailable")
    job.evidence.append("Explicit full-time employment")
    job.experience = experience(job.description)
    years = list(YEARS.finditer(job.description))
    if any(int(m.group(1)) >= 7 for m in years):
        return reject("Experience minimum exceeds mid-level range")
    if years and all(int(m.group(1)) < 2 and
                     (not m.group(2) or int(m.group(2)) <= 2) for m in years):
        return reject("Experience requirements indicate entry-level")
    level = LEVEL2.search(job.title)
    metadata_level = re.search(r"\b(mid[- ]level|intermediate|sde\s*2|engineer\s*ii)\b",
                               job.level or "", re.I)
    if level or metadata_level:
        job.evidence.append("Explicit level: " + (level.group(0) if level else job.level))
    else:
        mid = re.search(r"\b(mid[- ]level|intermediate)\b", job.description, re.I)
        relevant_years = any(3 <= int(m.group(1)) <= 6 for m in years)
        ownership = re.search(
            r"\b(?:own|design|develop|implement)\w*\b.{0,90}\b(?:services|systems|components|apis)\b",
            job.description, re.I)
        delivery = re.search(r"\b(testing|unit tests|deploy|production|ship)\b", job.description, re.I)
        if not (mid and relevant_years and ownership and delivery):
            return reject("SDE2 equivalence uncertain; years alone are not level evidence")
        job.evidence.extend([mid.group(0), ownership.group(0), delivery.group(0)])
    if require_verified and not job.verified:
        return reject("Live application acceptance unverified")
    if job.verified:
        job.evidence.append("Live official application page verified")
    if not job.arrangement:
        match = re.search(
            r"\b(?:this role|this position|work arrangement|working model|work location)"
            r".{0,35}\b(hybrid|on[- ]site|remote)\b", job.description, re.I)
        job.arrangement = match.group(1) if match else None
    return True
